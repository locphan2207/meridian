#!/usr/bin/env bash
#
# Release main if the VM is not already running it. Built to run unattended:
# an hourly Claude Code session runs this and reports what it said.
#
#   ./deploy/release-agent.sh           release origin/main if it is new
#   ./deploy/release-agent.sh --check   only say whether it is new
#
# It ships code and nothing else. The app's settings stay whatever the VM has:
# every variable release.sh would write is cleared before it runs, so a stray
# STRIPE_* in the agent's environment cannot reach production.
#
# Credentials are the `meridian-release` service account, which can build and
# deploy Meridian and do nothing else — deploy/README.md, "The release agent".
# Its key arrives as MERIDIAN_RELEASE_KEY, the JSON exactly as Google downloads
# it, and is active for this run only. With no key, whatever gcloud is signed in
# as is used instead, so the same script runs from a laptop.
#
# Exit codes, which whoever runs this reports on:
#   0  released, or nothing new
#   2  no usable credentials
#   3  main failed its checks; nothing was released
#   4  the release failed before anything changed on the VM
#   5  the release failed after deploying, and the previous image is back
#   6  the release failed and so did the rollback: the site needs a person

set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."

case "${1:-}" in
	--check) MODE=check ;;
	--help | -h) sed -n '2,27p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
	'') MODE=release ;;
	*) echo "Unknown option: $1" >&2; exit 64 ;;
esac

# ---- Credentials -------------------------------------------------------------
#
# When token-file auth is already provided by the host (e.g. Antigravity remote
# environments), use it directly. Otherwise clear any placeholder access token
# and, if MERIDIAN_RELEASE_KEY is set, activate that service account for this
# run. The key is written to a private file only for as long as gcloud takes to
# read it.

if [ -n "${CLOUDSDK_AUTH_ACCESS_TOKEN_FILE:-}" ] && [ -r "$CLOUDSDK_AUTH_ACCESS_TOKEN_FILE" ]; then
	:
else
	# Claude Code's cloud containers set a placeholder token that gcloud prefers
	# to any real credential. Harmless to clear anywhere else.
	unset CLOUDSDK_AUTH_ACCESS_TOKEN

	if [ -n "${MERIDIAN_RELEASE_KEY:-}" ]; then
		key="$(umask 077 && mktemp)"
		trap 'rm -f "$key"' EXIT

		# Strip optional surrounding single quotes if pasted from a shell export.
		raw_key="$MERIDIAN_RELEASE_KEY"
		case "$raw_key" in
			\'*\') raw_key="${raw_key#\'}"; raw_key="${raw_key%\'}" ;;
		esac
		printf '%s' "$raw_key" >"$key"
		unset raw_key

		# The key names its own project, so the agent cannot release to a project
		# other than the one its account belongs to.
		key_project="$(tr -d '\n' <"$key" | sed -n 's/.*"project_id" *: *"\([^"]*\)".*/\1/p')"
		PROJECT_ID="${PROJECT_ID:-$key_project}"

		if ! gcloud auth activate-service-account --key-file="$key" --quiet >/dev/null 2>&1; then
			echo "MERIDIAN_RELEASE_KEY was refused by Google: the key may have been deleted or mistyped." >&2
			exit 2
		fi
		rm -f "$key"
	fi
fi

# shellcheck source=./config.sh
source deploy/config.sh
export PROJECT_ID

if ! gcloud_has_auth; then
	echo "No credentials: set MERIDIAN_RELEASE_KEY, or sign gcloud in." >&2
	exit 2
fi
if ! gcloud_uses_token_auth; then
	gcloud config set project "$PROJECT_ID" >/dev/null 2>&1
fi

# ---- What is new -------------------------------------------------------------
#
# The VM's `meridian-image` tag is the short commit release.sh built it from,
# so the comparison is one string. A tag that is not a commit — a `-dirty-`
# build, a rollback — differs from main by construction, which is the point:
# whatever is live that is not main's head gets replaced by main's head.

git fetch --quiet origin main
head="$(git rev-parse --short origin/main)"
live="$(vm_meta meridian-image)"
live="${live##*:}"

[ -n "$live" ] || {
	echo "Could not read the VM's image: is ${VM} in ${PROJECT_ID}, and may this account read it?" >&2
	exit 2
}

if [ "$live" = "$head" ]; then
	echo "Up to date: ${head} is live."
	exit 0
fi

subject="$(git log -1 --format=%s origin/main)"
if [ "$MODE" = check ]; then
	echo "New: ${head} (${subject}) is on main; ${live} is live."
	exit 0
fi

# ---- Checks ------------------------------------------------------------------
#
# On a clean checkout of main rather than this one, which may be a session's
# working copy with edits in it — release.sh would build those too, and tag the
# image `-dirty`. The same two checks the push-to-main pipeline runs.

tree="$(mktemp -d)"
# shellcheck disable=SC2329 # run by the EXIT trap below
cleanup() {
	git worktree remove --force "$tree" >/dev/null 2>&1 || rm -rf "$tree"
	[ -z "${key:-}" ] || rm -f "$key"
}
trap cleanup EXIT
git worktree add --quiet --detach "$tree" origin/main

step "Checking ${head}: ${subject}"
log="$(mktemp)"
if ! (cd "$tree" && npm ci --no-audit --no-fund --loglevel=error && npm run check && npm run test) >"$log" 2>&1; then
	tail -40 "$log" >&2
	echo "Main failed its checks at ${head}; nothing was released. ${live} is still live." >&2
	exit 3
fi
info "npm run check and npm run test pass"

# ---- Release -----------------------------------------------------------------

unset IDENTITY_PLATFORM_API_KEY INGEST_TOKEN STRIPE_SECRET_KEY STRIPE_WEBHOOK_SECRET \
	STRIPE_PRICE_PLUS_MONTHLY STRIPE_PRICE_PLUS_YEARLY STRIPE_PRICE_PRO POSTER_TOKEN PLUS_PREVIEW SITE_URL PUBLIC_TRADINGVIEW_CHART CF_BEACON_TOKEN SEC_USER_AGENT \
	PRICE_STORE_FAST_MS PRICE_STORE_SLOW_MS PRICE_STORE_OUTSIDE_MS PRICE_STORE_GATE_SHARE \
	METRICS_SMTP_USER METRICS_SMTP_PASS METRICS_EMAIL_TO METRICS_DIGEST_SCHEDULE METRICS_EXCLUDE_EMAILS

if "$tree/deploy/release.sh"; then
	echo "Released ${head} (${subject}); ${live} was live before. Roll back with: ./deploy/release.sh --tag ${live}"
	exit 0
fi

# A release can fail before the metadata write — the build, a check on the
# settings — and then the VM never heard about it. Only a release that got as
# far as the VM needs undoing.
now="$(vm_meta meridian-image)"
if [ "${now##*:}" = "$live" ]; then
	echo "The release of ${head} failed before reaching the VM; ${live} is still live." >&2
	exit 4
fi

warn "The release of ${head} failed after deploying. Putting ${live} back."
if "$tree/deploy/release.sh" --tag "$live"; then
	echo "The release of ${head} failed; ${live} is live again." >&2
	exit 5
fi

echo "The release of ${head} failed and so did the rollback to ${live}. The site needs a person." >&2
exit 6
