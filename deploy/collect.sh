#!/usr/bin/env bash
#
# The hourly chatter collection.
#
#   ./deploy/collect.sh          create or update the job, and the token it needs
#   ./deploy/collect.sh --off    pause it
#   ./deploy/collect.sh --on     resume it
#   ./deploy/collect.sh --now    run one collection immediately
#
# This is the one scheduled job that is not a cache warmer. `warm.sh` sends
# traffic at public read routes and changes nothing; this calls a *write*
# endpoint, and the difference drives everything below.
#
# ## Why a scheduler at all
#
# ApeWisdom and Tradestie answer "what is happening now" and keep no archive.
# Every other upstream this app reads will answer for the past when asked, so
# every other figure on screen is fetched, cached and thrown away. A multi-week
# chatter series cannot be fetched — it can only be accumulated, an hour at a
# time, by something that runs whether or not anyone is looking.
#
# ## Round the clock, unlike the warmers
#
# `warm.sh` runs weekdays 09:00–16:59 New York because that is when prices move.
# Reddit does not keep market hours — r/wallstreetbets is at its loudest after
# the close and through the weekend — so collecting only during the session
# would miss the part worth having. Hourly, always.
#
# ## The token, and why this script owns it
#
# `/api/ingest/social` requires a shared secret because the service is
# deliberately --allow-unauthenticated: it serves a public terminal, so the
# platform is not checking callers and the route has to. This script is the only
# place that secret is minted, and it re-syncs *both* sides — the service's
# environment and the scheduler's header — on every run.
#
# That matters because `release.sh` deploys with --set-env-vars, which replaces
# the whole environment. A release run without INGEST_TOKEN in its own
# environment will drop the variable and every scheduled collection starts
# answering 401. Re-running this script fixes it, which is why it is idempotent
# and safe to run at any time. Export the token to avoid the gap entirely:
#
#   export INGEST_TOKEN=$(./deploy/collect.sh --print-token)

set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
# shellcheck source=./config.sh
source deploy/config.sh

JOB=meridian-collect-social
HEADER=x-ingest-token
INGEST_PATH=/api/ingest/social

# Hourly, on the hour, every day. Cloud Scheduler's first three jobs are free
# and warm.sh uses two, so this is the third and still costs nothing.
SCHEDULE='0 * * * *'

require_gcloud
gcloud config set project "$PROJECT_ID" >/dev/null 2>&1

case "${1:-}" in
	--off)
		gcloud scheduler jobs pause "$JOB" --location="$REGION" && info "paused ${JOB}"
		exit 0
		;;
	--on)
		gcloud scheduler jobs resume "$JOB" --location="$REGION" && info "resumed ${JOB}"
		exit 0
		;;
esac

service_url() {
	gcloud run services describe "$SERVICE" --region="$REGION" \
		--format='value(status.url)' 2>/dev/null
}

URL="$(service_url)" || true
[ -n "$URL" ] || die "Service is not deployed. Run ./deploy/release.sh first."

# ---- The token --------------------------------------------------------------
#
# Read what the service already has, so re-running this does not invalidate a
# working scheduler job. The projection walks the container's env list; if it
# comes back empty for any reason we mint a new one and set both sides, which is
# the self-heal. Never fatal.

current_token() {
	gcloud run services describe "$SERVICE" --region="$REGION" --format=json 2>/dev/null \
		| tr -d ' \n' \
		| grep -o '"name":"INGEST_TOKEN","value":"[^"]*"' \
		| head -1 \
		| sed 's/.*"value":"//; s/"$//'
}

mint() {
	if command -v openssl >/dev/null 2>&1; then
		openssl rand -hex 32
	else
		# /dev/urandom is always there; this is the portable fallback.
		LC_ALL=C tr -dc 'a-f0-9' </dev/urandom | head -c 64
	fi
}

TOKEN="${INGEST_TOKEN:-$(current_token || true)}"

# Reports what is actually in force; it never mints. A caller exporting the
# output of this needs the token the scheduler is really sending, and printing
# a freshly-invented one would hand them a value nothing accepts.
if [ "${1:-}" = "--print-token" ]; then
	[ -n "$TOKEN" ] || die "No ingest token is set. Run ./deploy/collect.sh first."
	printf '%s\n' "$TOKEN"
	exit 0
fi

if [ -z "$TOKEN" ]; then
	TOKEN="$(mint)"
	info "minted a new ingest token"
fi

step "Setting the ingest token on ${SERVICE}"
# --update-env-vars merges, unlike release.sh's --set-env-vars, so this adds the
# token without disturbing NODE_ENV or the project id.
gcloud run services update "$SERVICE" \
	--region="$REGION" \
	--update-env-vars="INGEST_TOKEN=${TOKEN}" \
	>/dev/null
info "INGEST_TOKEN set"

# ---- Run one now, if asked --------------------------------------------------

if [ "${1:-}" = "--now" ]; then
	step "Collecting once"
	curl -fsS -X POST "${URL}${INGEST_PATH}" -H "${HEADER}: ${TOKEN}" \
		|| die "Collection failed. Is the revision serving traffic?"
	printf '\n'
	exit 0
fi

# ---- The job ----------------------------------------------------------------

step "Scheduling the hourly collection"

verb=create
gcloud scheduler jobs describe "$JOB" --location="$REGION" >/dev/null 2>&1 && verb=update

gcloud scheduler jobs "$verb" http "$JOB" \
	--location="$REGION" \
	--schedule="$SCHEDULE" \
	--time-zone=UTC \
	--uri="${URL}${INGEST_PATH}" \
	--http-method=POST \
	--update-headers="${HEADER}=${TOKEN}" \
	--attempt-deadline=120s \
	--max-retry-attempts=3 \
	>/dev/null

info "${verb}d ${JOB} → ${INGEST_PATH}"
info "hourly ${SCHEDULE} UTC, retried up to 3 times"
info ""
info "Keep this token so a release does not blank it:"
info "  export INGEST_TOKEN=\$(./deploy/collect.sh --print-token)"
