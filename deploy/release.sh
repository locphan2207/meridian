#!/usr/bin/env bash
#
# Build the current commit and deploy it to the VM.
#
#   ./deploy/release.sh              build, deploy, wait for it, verify
#   ./deploy/release.sh --tag TAG    deploy an image that is already built —
#                                    one CI pushed, or yesterday's, to roll back
#   ./deploy/release.sh --verify     just re-run the checks against what's live
#
# Deploying is a metadata write. The image tag and any environment variables you
# pass go into the VM's metadata; deploy/vm/meridian-vm.sh on the VM sees the
# change and restarts the app on the new image. No SSH, no open port 22.
#
# Environment variables are carried forward automatically: each is its own
# metadata key, and only the ones set in YOUR environment when you run this are
# written. To change one, export it; to remove one, export it empty.
#
#   STRIPE_PRICE_PLUS_YEARLY=price_... ./deploy/release.sh
#   PUBLIC_TRADINGVIEW_CHART= ./deploy/release.sh       (removes it)
#   CF_BEACON_TOKEN=<32 hex> ./deploy/release.sh        (Cloudflare Web Analytics)
#   SEC_USER_AGENT="Meridian ops@…" ./deploy/release.sh  (SEC fair access: a contact)
#   PRICE_STORE_SLOW_MS=600000 ./deploy/release.sh      (the price store's slow tier)

set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
# shellcheck source=./config.sh
source deploy/config.sh

MODE=deploy
TAG=''
case "${1:-}" in
	--tag)
		MODE=tag
		TAG="${2:-}"
		[ -n "$TAG" ] || die "--tag needs a tag. List them: gcloud artifacts docker tags list ${IMAGE}"
		;;
	--verify) MODE=verify ;;
	--help|-h) sed -n '2,21p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
	'') ;;
	*) die "Unknown option: $1" ;;
esac

require_gcloud
if ! gcloud_uses_token_auth; then
	gcloud config set project "$PROJECT_ID" >/dev/null 2>&1
fi

vm_exists || die "No VM yet. Run: DOMAIN=your.domain ./deploy/provision.sh"

URL="$(site_url)" || true
[ -n "$URL" ] || die "The VM has no domain. Run: DOMAIN=your.domain ./deploy/provision.sh"

# ---- Verify ------------------------------------------------------------------
#
# Six checks against the live site. Three of them are things that opening the
# page in a browser would not catch.

verify() {
	local url="$1"

	step "Verifying ${url}"

	# These checks go through DNS and the certificate, as a visitor does. Until
	# DNS points at the VM they would be checking some other server — the old
	# Cloud Run service, or nothing — so first make sure it is this one. Direct,
	# not through any proxy, or the address seen would be the proxy's.
	local vm_ip reached
	vm_ip="$(gcloud_project compute instances describe "$VM" --zone="$ZONE" \
		--format='value(networkInterfaces[0].accessConfigs[0].natIP)')"
	reached="$(curl --noproxy '*' -sk -o /dev/null --connect-timeout 10 -w '%{remote_ip}' "$url/" 2>/dev/null || true)"
	if [ "$reached" != "$vm_ip" ]; then
		cat >&2 <<-EOF

		  ${url} reaches ${reached:-nothing}, not this VM (${vm_ip}).

		  Point DNS for $(site_domain) at ${vm_ip} — an A record, and no AAAA
		  record pointing anywhere else — then check again:

		    $0 --verify

		EOF
		exit 1
	fi
	info "DNS                  ${vm_ip}"

	# Caddy asks Let's Encrypt for the certificate once DNS resolves here, so
	# a first release can be a minute ahead of it.
	local code tries=0
	while :; do
		code=$(curl -sS -o /dev/null -w '%{http_code}' "$url/" 2>/dev/null || echo 000)
		[ "$code" = 200 ] && break
		tries=$((tries + 1))
		[ "$tries" -lt 12 ] || die "Root returned ${code}, expected 200."
		sleep 5
	done
	info "root                 200"

	# Cold then warm on the expensive route. The second should be dramatically
	# faster — that is the shared cache doing the job it exists for.
	local cold warm
	cold=$(curl -sS -o /dev/null -w '%{time_total}' "$url/api/overview" || echo 0)
	warm=$(curl -sS -o /dev/null -w '%{time_total}' "$url/api/overview" || echo 0)
	info "/api/overview        cold ${cold}s → warm ${warm}s"

	# A real company record. `partial` names upstreams that failed; empty is
	# everything answering.
	if command -v jq >/dev/null 2>&1; then
		curl -sS "$url/api/company/NVDA" \
			| jq -r '"    /api/company/NVDA    \(.name) · cap \(.marketCap) · partial \(.partial)"' \
			|| warn "company record did not parse"

		# The chain is one of the heavier reads.
		curl -sS "$url/api/chain/AAPL" \
			| jq -r '"    /api/chain/AAPL      \(.expiry) · \(.rows|length) rows · maxPain \(.maxPain)"' \
			|| warn "chain did not parse"

		# The screener's population, a bare array of rows — UNIVERSE_SIZE of
		# them unless the upstream answered short.
		curl -sS "$url/api/universe" \
			| jq -r '"    /api/universe        \(length) rows"' \
			|| warn "universe did not parse"

		# Cache freshness, read straight off the payload. The overview carries
		# `at`, so staleness is observable from outside the process with no
		# instrumentation at all. (The universe is an array and carries none.)
		curl -sS "$url/api/overview" \
			| jq -r '"    /api/overview        answer is \((now*1000 - .at)/1000|floor)s old"' \
			|| warn "overview did not parse"
	else
		warn "jq not installed — skipping payload checks"
		info "brew install jq  /  apt install jq"
	fi

	# Container-Optimized OS ships the journal as structured entries, so the
	# text is in jsonPayload.MESSAGE and never in textPayload. The journal has
	# the app, Caddy and the VM script, since each unit runs its container in
	# the foreground; cos_containers repeats the first two under `message`.
	#
	# It also has COS's own services, and around every release one of them
	# asks D-Bus for ChromiumOS's session manager, which COS does not run —
	# six lines, none of them ours, taking six of the twenty. They are left
	# out by their text rather than by keeping only our units, because a field
	# name this script had wrong would turn the section into a permanent
	# "none", and that looks exactly like a healthy release.
	step "Recent errors"
	local id
	id="$(gcloud_project compute instances describe "$VM" --zone="$ZONE" --format='value(id)')"
	gcloud_project logging read \
		"resource.type=\"gce_instance\" AND resource.labels.instance_id=\"${id}\" AND (jsonPayload.MESSAGE:\"error\" OR jsonPayload.MESSAGE:\"unhandled\" OR jsonPayload.MESSAGE:\"throw\") AND NOT jsonPayload.MESSAGE:\"org.chromium.SessionManager\"" \
		--freshness=15m --limit=20 --format='value(jsonPayload.MESSAGE)' 2>/dev/null \
		| grep . || info "none"
}

if [ "$MODE" = verify ]; then
	verify "$URL"
	exit 0
fi

# ---- The environment ---------------------------------------------------------
#
# The variables this script manages. Each one set in the caller's environment
# is written if it differs from the VM's; each one left unset keeps whatever the
# VM already has. So re-exporting the same key every time restarts nothing.
#
# SITE_URL needs setting only to send Stripe's customers somewhere other than
# this site: without it, the VM sets it to https://<its domain>. NODE_OPTIONS
# defaults on the VM to --max-old-space-size=384 unless overridden here.
MANAGED=(
	IDENTITY_PLATFORM_API_KEY
	INGEST_TOKEN
	STRIPE_SECRET_KEY
	STRIPE_WEBHOOK_SECRET
	STRIPE_PRICE_PLUS_MONTHLY
	STRIPE_PRICE_PLUS_YEARLY
	STRIPE_PRICE_PRO
	POSTER_TOKEN
	LAUNCH_OFFER
	LAUNCH_OFFER_UNTIL
	PLUS_PREVIEW
	SITE_URL
	PUBLIC_TRADINGVIEW_CHART
	CF_BEACON_TOKEN
	SEC_USER_AGENT
	PRICE_STORE_FAST_MS
	PRICE_STORE_SLOW_MS
	PRICE_STORE_OUTSIDE_MS
	PRICE_STORE_GATE_SHARE
	METRICS_SMTP_USER
	METRICS_SMTP_PASS
	METRICS_EMAIL_TO
	METRICS_DIGEST_SCHEDULE
	METRICS_EXCLUDE_EMAILS
	NODE_OPTIONS
	IN_PROCESS_JOBS
)

# What each variable will be after this release: `EFF_<NAME>`. Plain variables
# rather than an associative array, because macOS still ships bash 3.2.
effective() { eval "printf '%s' \"\${EFF_$1:-}\""; }

WRITE=()
REMOVE=()
for var in "${MANAGED[@]}"; do
	current="$(vm_meta "env-${var}")"
	value="$current"
	if eval "[ -n \"\${$var+set}\" ]"; then
		value="$(eval "printf '%s' \"\${$var}\"")"
		case "$value" in *$'\n'*) die "${var} contains a newline; the VM's env file cannot hold it." ;; esac
		if [ "$value" != "$current" ]; then
			if [ -n "$value" ]; then WRITE+=("env-${var}" "$value"); else REMOVE+=("env-${var}"); fi
		fi
	fi
	printf -v "EFF_${var}" '%s' "$value"
done

# Refuse early rather than at boot. The container sets NODE_ENV=production, and
# the accounts layer will not start in production on the in-memory driver — a
# release that accepted sign-ups and lost them at the next deploy is a failure
# discovered by a user. Needed once; after that the VM keeps it.
if [ -z "$(effective IDENTITY_PLATFORM_API_KEY)" ]; then
	cat >&2 <<-EOF

	  IDENTITY_PLATFORM_API_KEY is not set on the VM, and the app would fail to start.

	  It is the Web API key from Identity Platform (not a secret — it identifies
	  the project and authorises nothing). bootstrap.sh prints where to find it:

	    IDENTITY_PLATFORM_API_KEY=AIza... $0 $*

	EOF
	exit 1
fi

# All four, or none. A key with no webhook secret is a release that can charge
# a card and can never be told that it did; one price without the other is an
# upgrade sheet with a button that fails. Refused here rather than deployed as
# a release that quietly sells nothing.
#
# STRIPE_PRICE_PRO is retired (#358): still managed, so exporting it empty
# removes it from the VM, but it counts for nothing and the app ignores it.
STRIPE_SET=0
for var in STRIPE_SECRET_KEY STRIPE_WEBHOOK_SECRET STRIPE_PRICE_PLUS_MONTHLY STRIPE_PRICE_PLUS_YEARLY; do
	[ -n "$(effective "$var")" ] && STRIPE_SET=$((STRIPE_SET + 1))
done

if [ "$STRIPE_SET" -eq 0 ]; then
	info "No Stripe configuration. Meridian Plus is off and nothing is gated."
elif [ "$STRIPE_SET" -lt 4 ]; then
	cat >&2 <<-EOF

	  Stripe is partly configured, and the app would sell nothing.

	  STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET, STRIPE_PRICE_PLUS_MONTHLY and
	  STRIPE_PRICE_PLUS_YEARLY are all required together — see .env.example.
	  Set the missing ones, or export all four empty to turn Plus off.

	EOF
	exit 1
fi

# Both SMTP credentials, or neither. A user without an app password (or the
# reverse) would fail every morning's digest; with neither set, metrics
# collection still runs and the email digest stays cleanly off.
METRICS_SMTP_SET=0
for var in METRICS_SMTP_USER METRICS_SMTP_PASS; do
	[ -n "$(effective "$var")" ] && METRICS_SMTP_SET=$((METRICS_SMTP_SET + 1))
done

if [ "$METRICS_SMTP_SET" -eq 0 ]; then
	info "No metrics SMTP configuration. Daily metrics collection is active; email digest is off."
elif [ "$METRICS_SMTP_SET" -lt 2 ]; then
	cat >&2 <<-EOF

	  Metrics SMTP is partly configured, and daily digest delivery would fail.

	  METRICS_SMTP_USER and METRICS_SMTP_PASS are required together — see .env.example.
	  Set the missing one, or export both empty to leave the email digest off.

	EOF
	exit 1
fi

# The billing layer reads SITE_URL on the first checkout, not at start, so a bad
# one would deploy cleanly and break the one page that takes money.
case "$(effective SITE_URL)" in
	'' | http://* | https://*) ;;
	*) die "SITE_URL must start with https:// (or http://), not: $(effective SITE_URL)" ;;
esac

# The app drops a malformed analytics token with one log line on the VM, which
# nobody reads; the dashboard would just stay at zero. Say so here instead.
case "$(effective CF_BEACON_TOKEN)" in
	'') ;;
	*[!0-9a-fA-F]*) die "CF_BEACON_TOKEN must be the 32 hex characters from the Web Analytics snippet's \"token\", not: $(effective CF_BEACON_TOKEN)" ;;
	*) [ "${#EFF_CF_BEACON_TOKEN}" -eq 32 ] \
		|| die "CF_BEACON_TOKEN must be 32 hex characters; this one is ${#EFF_CF_BEACON_TOKEN}." ;;
esac

[ -n "$(effective INGEST_TOKEN)" ] \
	|| warn "No INGEST_TOKEN on the VM. Run ./deploy/collect.sh to start hourly collection."

# ---- Build -------------------------------------------------------------------

if [ "$MODE" = deploy ]; then
	TAG="$(git rev-parse --short HEAD 2>/dev/null || date +%Y%m%d-%H%M%S)"

	# The VM restarts when the image *reference* changes, so a second build of
	# the same commit under the same tag would never reach it. Uncommitted
	# files get a tag of their own, which also keeps the commit's tag honest.
	if ! git diff --quiet HEAD 2>/dev/null; then
		TAG="${TAG}-dirty-$(date +%Y%m%d-%H%M%S)"
		warn "Working tree is dirty, so this build is tagged ${TAG}."
	fi

	step "Building ${IMAGE}:${TAG}"
	gcloud_project builds submit \
		--config=deploy/build.yaml \
		--region="$REGION" \
		--substitutions="_IMAGE=${IMAGE},_TAG=${TAG}"
else
	step "Using ${IMAGE}:${TAG}"
	gcloud_project artifacts docker images describe "${IMAGE}:${TAG}" >/dev/null 2>&1 \
		|| die "No image ${IMAGE}:${TAG}. List them: gcloud artifacts docker tags list ${IMAGE}"
	info "found"
fi

# ---- Deploy ------------------------------------------------------------------

NEW_IMAGE="${IMAGE}:${TAG}"
OLD_IMAGE="$(vm_meta meridian-image)"

step "Deploying to ${VM}"

if [ "$NEW_IMAGE" = "$OLD_IMAGE" ] && [ "${#WRITE[@]}" -eq 0 ] && [ "${#REMOVE[@]}" -eq 0 ]; then
	info "already running this image with this environment — nothing restarts"
else
	# Removing a key is its own metadata write, so the VM restarts once for it
	# and again for the rest. Removals are rare; a second restart is cheaper
	# than a mechanism to avoid it.
	if [ "${#REMOVE[@]}" -gt 0 ]; then
		gcloud_project compute instances remove-metadata "$VM" --zone="$ZONE" \
			--keys="$(IFS=,; echo "${REMOVE[*]}")" >/dev/null
		info "removed ${REMOVE[*]}"
	fi

	RELEASE="${TAG}.$(date +%Y%m%d-%H%M%S)"
	vm_set_meta meridian-image "$NEW_IMAGE" meridian-release "$RELEASE" ${WRITE[@]+"${WRITE[@]}"}
	info "meridian-image = ${NEW_IMAGE}"
	for ((i = 0; i < ${#WRITE[@]}; i += 2)); do info "${WRITE[i]} set"; done

	# The VM restarts the app within seconds of the write, and reports the
	# release once the new process answers on its own port. Until then the old
	# release is still the one answering, which is why a 200 from the site
	# proves nothing. Caddy answers 502 for the few seconds in between — the
	# one cost of a single machine.
	step "Waiting for release ${RELEASE}"
	deadline=$((SECONDS + 300))
	running=''
	until [ "$running" = "$RELEASE" ]; do
		if [ "$SECONDS" -ge "$deadline" ]; then
			warn "Not serving ${RELEASE} after 5 minutes; the VM reports ${running:-nothing}."
			warn "Logs: gcloud logging read 'resource.type=\"gce_instance\"' --freshness=10m"
			[ -z "$OLD_IMAGE" ] || warn "Roll back: $0 --tag ${OLD_IMAGE##*:}"
			die "Release failed."
		fi
		sleep 5
		running="$(gcloud_project compute instances get-guest-attributes "$VM" --zone="$ZONE" \
			--query-path=meridian/release --format='value(value)' 2>/dev/null || true)"
	done
	info "the VM is serving it"
fi

verify "$URL"

step "Live at ${URL}"
if [ -n "$OLD_IMAGE" ] && [ "$OLD_IMAGE" != "$NEW_IMAGE" ]; then
	info "roll back with: ./deploy/release.sh --tag ${OLD_IMAGE##*:}"
fi
