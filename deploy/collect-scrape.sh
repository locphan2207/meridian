#!/usr/bin/env bash
#
# The daily scrape: every target in scrape/targets.json, read once and stored.
#
#   ./deploy/collect-scrape.sh          create or update the job, and the TTL policy
#   ./deploy/collect-scrape.sh --off    pause it
#   ./deploy/collect-scrape.sh --on     resume it
#   ./deploy/collect-scrape.sh --now    run one scrape immediately
#
# A sibling of `collect-news.sh`, `collect-intraday.sh` and
# `collect-politicians.sh`, and the same kind of job: Cloud Scheduler calling
# a guarded write endpoint, `/api/ingest/scrape`, with the shared secret in
# `x-ingest-token`. Each run writes `scrapeRuns/{YYYY-MM-DD}` (New York date);
# a second run the same day replaces that day.
#
# ## Why 06:20 New York time, daily
#
# Once a day is what the owner asked for. 06:20 is before the session and
# off the hour, when Scheduler's own traffic is lightest. The schedule is in
# America/New_York, so it follows daylight saving without being edited.
#
# ## Cost
#
# One more job, $0.10 a month past Scheduler's three free ones. A run is the
# target list — each target a robots.txt read (held an hour) and one page,
# one a second per host — and one Firestore write.
#
# ## The token
#
# The same `INGEST_TOKEN` `collect.sh` mints and keeps on the VM. This script
# reads it and never mints one: if there is none, run `./deploy/collect.sh` first.
#
# ## Expiry
#
# A run is kept ninety days after its date. Firestore's TTL deletes it — a
# policy on `scrapeRuns.expireAt` — so there is no prune job. Enabling a
# policy that is already enabled is a no-op.

set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
# shellcheck source=./config.sh
source deploy/config.sh

JOB=meridian-scrape
HEADER=x-ingest-token
INGEST_PATH=/api/ingest/scrape

# 06:20 New York time, every day.
SCHEDULE='20 6 * * *'
TIME_ZONE=America/New_York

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

URL="$(site_url)" || true
[ -n "$URL" ] || die "No site yet. Run ./deploy/provision.sh and ./deploy/release.sh first."

TOKEN="${INGEST_TOKEN:-$(vm_meta env-INGEST_TOKEN || true)}"
[ -n "$TOKEN" ] || die "No ingest token on ${VM}. Run ./deploy/collect.sh first; it mints the token every job uses."

# ---- Run one now, if asked --------------------------------------------------

if [ "${1:-}" = "--now" ]; then
	step "Scraping once"
	curl -fsS -X POST "${URL}${INGEST_PATH}" -H "${HEADER}: ${TOKEN}" --max-time 300
	printf '\n'
	exit 0
fi

# ---- Expiry -----------------------------------------------------------------

step "Enabling the ninety-day expiry on stored runs"
gcloud firestore fields ttls update expireAt \
	--collection-group=scrapeRuns \
	--enable-ttl \
	--async \
	>/dev/null
info "TTL on scrapeRuns.expireAt"

# ---- The job ----------------------------------------------------------------

step "Scheduling the daily scrape"

verb=create
headers=--headers
if gcloud scheduler jobs describe "$JOB" --location="$REGION" >/dev/null 2>&1; then
	verb=update
	headers=--update-headers
fi

gcloud scheduler jobs "$verb" http "$JOB" \
	--location="$REGION" \
	--schedule="$SCHEDULE" \
	--time-zone="$TIME_ZONE" \
	--uri="${URL}${INGEST_PATH}" \
	--http-method=POST \
	"${headers}=${HEADER}=${TOKEN}" \
	--attempt-deadline=300s \
	--max-retry-attempts=1 \
	>/dev/null

info "${verb}d ${JOB} → ${INGEST_PATH}"
info "${SCHEDULE} (${TIME_ZONE}), retried once"
