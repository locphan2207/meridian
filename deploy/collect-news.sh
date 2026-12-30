#!/usr/bin/env bash
#
# The 15-minute news collection: GDELT's files, read into the store.
#
# NOTE: Production now runs this 15-minute schedule in-process by default
# (`IN_PROCESS_JOBS`, `src/lib/server/jobs.ts`). Keep this script for enabling
# Firestore TTL policies, running one manual collection (`--now`), pausing
# (`--off`), resuming (`--on`), or falling back to Cloud Scheduler with
# `IN_PROCESS_JOBS=off`.
#
#   ./deploy/collect-news.sh          create or update the fallback job, and the TTL policies
#   ./deploy/collect-news.sh --off    pause the Cloud Scheduler job
#   ./deploy/collect-news.sh --on     resume the Cloud Scheduler job
#   ./deploy/collect-news.sh --now    run one collection immediately
#
# The sibling of `collect.sh`, and the same kind of job: Cloud Scheduler
# calling a guarded write endpoint, `/api/ingest/news`, with the shared
# secret in `x-ingest-token`. A separate script so the hourly chatter job and
# this one each read on their own; they share the token and nothing else.
#
# ## Why every fifteen minutes
#
# GDELT publishes one Global Knowledge Graph file per quarter hour, and the
# route reads the files newer than its last run (at most eight, two hours, if
# the job was down). Running at GDELT's own cadence keeps a headline at most
# about fifteen minutes behind its file. Round the clock: news has no market
# hours.
#
# ## Cost
#
# Cloud Scheduler's first three jobs are free and three are in use (two
# warmers and the chatter collection), so this fourth is $0.10 a month — the
# owner's accepted cost (October 2026). Firestore writes are ~1,700 a day,
# inside the free 20,000; see `domain/newsArchive.ts`.
#
# ## The token
#
# The same `INGEST_TOKEN` `collect.sh` mints and keeps on the VM. This script
# reads it and never mints one: if there is none, run `./deploy/collect.sh`
# first, which sets both sides for the chatter job too.
#
# ## Expiry
#
# Stored news is kept fourteen days. Firestore's TTL deletes it — a policy on
# the `expireAt` field of `newsCompanies` and `newsSlots` — so there is no
# prune job. This script enables both policies; enabling one already enabled
# is a no-op. TTL deletes count against the free tier's 20,000 deletes a day:
# ~96 slot packs, plus one per company that goes quiet.

set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
# shellcheck source=./config.sh
source deploy/config.sh

JOB=meridian-collect-news
HEADER=x-ingest-token
INGEST_PATH=/api/ingest/news

# Every fifteen minutes, five minutes after each GDELT slot so its file has
# usually been published; one that has not is read by the next run.
SCHEDULE='5,20,35,50 * * * *'

require_gcloud
if ! gcloud_uses_token_auth; then
	gcloud config set project "$PROJECT_ID" >/dev/null 2>&1
fi

case "${1:-}" in
	--off)
		gcloud_project scheduler jobs pause "$JOB" --location="$REGION" --quiet && info "paused ${JOB}"
		exit 0
		;;
	--on)
		gcloud_project scheduler jobs resume "$JOB" --location="$REGION" --quiet && info "resumed ${JOB}"
		exit 0
		;;
esac

URL="$(site_url)" || true
[ -n "$URL" ] || die "No site yet. Run ./deploy/provision.sh and ./deploy/release.sh first."

TOKEN="$(ingest_token)"
[ -n "$TOKEN" ] || die "No ingest token found. Run ./deploy/collect.sh first; it mints the token both jobs use."

# ---- Run one now, if asked --------------------------------------------------

if [ "${1:-}" = "--now" ]; then
	step "Collecting once"
	# One run reads up to eight 4 MB files, so give it time.
	curl -fsS -X POST "${URL}${INGEST_PATH}" -H "${HEADER}: ${TOKEN}" --max-time 300
	printf '\n'
	exit 0
fi

# ---- Expiry -----------------------------------------------------------------

step "Enabling the fourteen-day expiry on stored news"
for group in newsCompanies newsSlots; do
	gcloud_project firestore fields ttls update expireAt \
		--collection-group="$group" \
		--enable-ttl \
		--async \
		--quiet \
		>/dev/null
	info "TTL on ${group}.expireAt"
done

# ---- The job ----------------------------------------------------------------

step "Scheduling the 15-minute news collection"

verb=create
headers=--headers
if gcloud_project scheduler jobs describe "$JOB" --location="$REGION" --quiet >/dev/null 2>&1; then
	verb=update
	headers=--update-headers
fi

gcloud_project scheduler jobs "$verb" http "$JOB" \
	--location="$REGION" \
	--schedule="$SCHEDULE" \
	--time-zone=UTC \
	--uri="${URL}${INGEST_PATH}" \
	--http-method=POST \
	"${headers}=${HEADER}=${TOKEN}" \
	--attempt-deadline=300s \
	--max-retry-attempts=1 \
	--quiet \
	>/dev/null

info "${verb}d ${JOB} → ${INGEST_PATH}"
info "every 15 minutes (${SCHEDULE} UTC), retried once"
