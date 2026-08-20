#!/usr/bin/env bash
#
# Build the current commit and deploy it to Cloud Run.
#
#   ./deploy/release.sh              build, deploy, take traffic, verify
#   ./deploy/release.sh --candidate  deploy with no traffic, on its own URL
#   ./deploy/release.sh --promote    route all traffic to the newest revision
#   ./deploy/release.sh --verify     just re-run the checks against what's live
#
# Optional, and genuinely optional: set VITE_FINNHUB_KEY in the environment to
# bake a streaming key into the bundle. Without one the feed polls every 20s
# and the chip reads DELAYED PX, which is accurate rather than degraded.

set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
# shellcheck source=./config.sh
source deploy/config.sh

MODE=deploy
case "${1:-}" in
	--candidate) MODE=candidate ;;
	--promote)   MODE=promote ;;
	--verify)    MODE=verify ;;
	--help|-h)   sed -n '2,14p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
	'')          ;;
	*)           die "Unknown option: $1" ;;
esac

require_gcloud
gcloud config set project "$PROJECT_ID" >/dev/null 2>&1

service_url() {
	gcloud run services describe "$SERVICE" --region="$REGION" \
		--format='value(status.url)' 2>/dev/null
}

# ---- Verify ------------------------------------------------------------------
#
# Six checks against the live service. Three of them are things that opening the
# page in a browser would not catch.

verify() {
	local url="$1"
	[ -n "$url" ] || die "Service is not deployed yet."

	step "Verifying ${url}"

	local code
	code=$(curl -sS -o /dev/null -w '%{http_code}' "$url/" || echo 000)
	[ "$code" = "200" ] || die "Root returned ${code}, expected 200."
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

		# A liquid chain is ~1.6 MB from Cboe — the single heaviest read.
		curl -sS "$url/api/chain/AAPL" \
			| jq -r '"    /api/chain/AAPL      \(.expiry) · \(.rows|length) rows · maxPain \(.maxPain)"' \
			|| warn "chain did not parse"

		# Cache freshness, read straight off the payload. Every shape in
		# data/api.ts carries `at`, so staleness is observable from outside the
		# process with no instrumentation at all.
		curl -sS "$url/api/universe" \
			| jq -r '"    /api/universe        answer is \((now*1000 - .at)/1000|floor)s old"' \
			|| warn "universe did not parse"
	else
		warn "jq not installed — skipping payload checks"
		info "brew install jq  /  apt install jq"
	fi

	step "Recent errors"
	gcloud run services logs read "$SERVICE" --region="$REGION" --limit=20 \
		2>/dev/null | grep -iE 'error|unhandled|throw' || info "none"
}

if [ "$MODE" = verify ]; then
	verify "$(service_url)"
	exit 0
fi

# ---- Promote -----------------------------------------------------------------

if [ "$MODE" = promote ]; then
	step "Routing all traffic to the newest revision"
	gcloud run services update-traffic "$SERVICE" --region="$REGION" --to-latest
	verify "$(service_url)"
	exit 0
fi

# ---- Build -------------------------------------------------------------------

if ! git diff --quiet HEAD 2>/dev/null; then
	warn "Working tree is dirty. The image is built from these files, but the"
	warn "tag will name a commit that does not contain them."
fi

TAG="$(git rev-parse --short HEAD 2>/dev/null || date +%Y%m%d-%H%M%S)"

step "Building ${IMAGE}:${TAG}"
if [ -n "${VITE_FINNHUB_KEY:-}" ]; then
	info "streaming key present — bundle will read LIVE PX"
else
	info "no streaming key — feed polls, chip reads DELAYED PX"
fi

gcloud builds submit \
	--config=deploy/build.yaml \
	--region="$REGION" \
	--substitutions="_IMAGE=${IMAGE},_TAG=${TAG},_FINNHUB_KEY=${VITE_FINNHUB_KEY:-}"

# ---- Deploy ------------------------------------------------------------------
#
# Every flag below is load-bearing; `deploy/README.md` says why for each. The
# two that matter most are --no-cpu-throttling, without which the cache's
# stale-while-revalidate path silently stops revalidating, and --max-instances,
# which bounds how hard a traffic spike hits four upstreams that publish no
# rate limit.

# Refuse early rather than at boot. The container sets NODE_ENV=production, and
# the accounts layer will not start in production on the in-memory driver — a
# revision that accepted sign-ups and lost them at the next deploy is a failure
# discovered by a user. Without a key the process exits on the first request and
# Cloud Run reports a health-check failure that says nothing about why.
if [ -z "${IDENTITY_PLATFORM_API_KEY:-}" ]; then
	cat >&2 <<-EOF

	  IDENTITY_PLATFORM_API_KEY is not set, and this revision would fail to start.

	  It is the Web API key from Identity Platform (not a secret — it identifies
	  the project and authorises nothing). bootstrap.sh prints where to find it:

	    IDENTITY_PLATFORM_API_KEY=AIza... $0 $*

	EOF
	exit 1
fi

# The ingest token is minted by `collect.sh`, not here, but `--set-env-vars`
# below replaces the whole environment — so a deploy that does not carry it
# forward drops it, and every scheduled collection starts answering 401. Read
# what the running service has and pass it back in.
#
# Best-effort by design: if the read fails, the deploy still proceeds and
# `./deploy/collect.sh` re-syncs both the service and the scheduler's header.
# The collection is the thing that self-heals; the release must not block on it.
if [ -z "${INGEST_TOKEN:-}" ]; then
	INGEST_TOKEN="$(
		gcloud run services describe "$SERVICE" --region="$REGION" --format=json 2>/dev/null \
			| tr -d ' \n' \
			| grep -o '"name":"INGEST_TOKEN","value":"[^"]*"' \
			| head -1 \
			| sed 's/.*"value":"//; s/"$//'
	)" || INGEST_TOKEN=''
fi

[ -n "${INGEST_TOKEN:-}" ] \
	|| warn "No INGEST_TOKEN carried forward. Run ./deploy/collect.sh after this to restore hourly collection."

# The Stripe variables have the same problem and a worse consequence.
#
# `--set-env-vars` replaces the whole environment, so a deploy that does not
# carry them forward drops all three — and the billing layer's default when
# nothing is configured is to sell nothing and **gate nothing**. That failure is
# silent and it is expensive: the service comes up healthy, serves every paid
# feature to everybody, and stops honouring subscriptions people are still being
# charged for.
#
# So they are read back off the running service, exactly as the ingest token is.
# Pass any of them in the environment to change them.
carry_env() {
	gcloud run services describe "$SERVICE" --region="$REGION" --format=json 2>/dev/null \
		| tr -d ' \n' \
		| grep -o "\"name\":\"$1\",\"value\":\"[^\"]*\"" \
		| head -1 \
		| sed 's/.*"value":"//; s/"$//'
}

# ALLOWED_ORIGINS and BASE_PATH are carried for the same reason and fail the
# same way.
#
# It is what lets a GitHub Pages deployment read this API at all (see
# `deploy/pages/README.md`). Dropping it does not break the service — every
# route keeps answering, and a curl against it looks perfect — it breaks the
# *browser*, which stops being allowed to read any of it. The site then loads
# its chrome and reports a failure in all seven panels, with nothing in the
# server log to say why. BASE_PATH is the sub-path that site is served from, and
# dropping it sends anyone returning from Stripe to a URL one segment short.
for var in STRIPE_SECRET_KEY STRIPE_WEBHOOK_SECRET STRIPE_PRICE_PRO SITE_URL ALLOWED_ORIGINS BASE_PATH; do
	[ -n "$(eval "printf '%s' \"\${$var:-}\"")" ] && continue
	printf -v "$var" '%s' "$(carry_env "$var" || true)"
done

# All three, or none. A key with no webhook secret is a revision that can charge
# a card and can never be told that it did, and the config layer refuses to
# start that way — better to say so here than to fail a health check.
STRIPE_SET=0
[ -n "${STRIPE_SECRET_KEY:-}" ] && STRIPE_SET=$((STRIPE_SET + 1))
[ -n "${STRIPE_WEBHOOK_SECRET:-}" ] && STRIPE_SET=$((STRIPE_SET + 1))
[ -n "${STRIPE_PRICE_PRO:-}" ] && STRIPE_SET=$((STRIPE_SET + 1))

if [ "$STRIPE_SET" -eq 3 ] && [ -z "${SITE_URL:-}" ]; then
	cat >&2 <<-EOF

	  Stripe is configured and SITE_URL is not, so this revision would refuse to
	  start — Stripe would return paying customers to http://localhost:5173.

	    SITE_URL=https://your-domain $0 $*

	EOF
	exit 1
fi

if [ "$STRIPE_SET" -eq 0 ]; then
	info "No Stripe configuration. Meridian Pro is off and nothing is gated."
elif [ "$STRIPE_SET" -lt 3 ]; then
	cat >&2 <<-EOF

	  Stripe is partly configured, and this revision would refuse to start.

	  STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET and STRIPE_PRICE_PRO are all
	  required together — see .env.example. Set the missing ones, or unset all
	  three to deploy with the paid tier off.

	EOF
	exit 1
fi

step "Deploying to Cloud Run"

TRAFFIC_ARGS=(--no-traffic --tag=candidate)
[ "$MODE" = deploy ] && TRAFFIC_ARGS=()

gcloud run deploy "$SERVICE" \
	--image="${IMAGE}:${TAG}" \
	--region="$REGION" \
	--service-account="$SA" \
	--allow-unauthenticated \
	--min-instances=1 \
	--max-instances=4 \
	--concurrency=80 \
	--cpu=1 \
	--memory=1Gi \
	--no-cpu-throttling \
	--cpu-boost \
	--timeout=60s \
	--set-env-vars="^:^NODE_ENV=production:PROTOCOL_HEADER=x-forwarded-proto:ADDRESS_HEADER=x-forwarded-for:BODY_SIZE_LIMIT=1M:GOOGLE_CLOUD_PROJECT=${PROJECT_ID}:IDENTITY_PLATFORM_API_KEY=${IDENTITY_PLATFORM_API_KEY:-}:INGEST_TOKEN=${INGEST_TOKEN:-}:STRIPE_SECRET_KEY=${STRIPE_SECRET_KEY:-}:STRIPE_WEBHOOK_SECRET=${STRIPE_WEBHOOK_SECRET:-}:STRIPE_PRICE_PRO=${STRIPE_PRICE_PRO:-}:SITE_URL=${SITE_URL:-}:ALLOWED_ORIGINS=${ALLOWED_ORIGINS:-}:BASE_PATH=${BASE_PATH:-}" \
	"${TRAFFIC_ARGS[@]}"

URL="$(service_url)"

if [ "$MODE" = candidate ]; then
	step "Candidate deployed, carrying no traffic"
	info "exercise it at the candidate--- prefix of ${URL}"
	info "promote with: ./deploy/release.sh --promote"
	exit 0
fi

verify "$URL"

step "Live at ${URL}"
