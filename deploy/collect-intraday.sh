#!/usr/bin/env bash
#
# The after-the-close intraday collection: each session's fifteen-minute
# closes, read into the store for the 5D chart.
#
# NOTE: Production now runs this 16:20 / 20:20 ET weekday schedule in-process
# by default (`IN_PROCESS_JOBS`, `src/lib/server/jobs.ts`). Keep this script
# for enabling the Firestore TTL policy, running one manual collection (`--now`),
# pausing (`--off`), resuming (`--on`), or falling back to Cloud Scheduler with
# `IN_PROCESS_JOBS=off`.
#
#   ./deploy/collect-intraday.sh          create or update the fallback job, and the TTL policy
#   ./deploy/collect-intraday.sh --off    pause the Cloud Scheduler job
#   ./deploy/collect-intraday.sh --on     resume the Cloud Scheduler job
#   ./deploy/collect-intraday.sh --now    run one collection immediately
#
# The third sibling of `collect.sh` and `collect-news.sh`, and the same kind
# of job: Cloud Scheduler calling a guarded write endpoint,
# `/api/ingest/intraday`, with the shared secret in `x-ingest-token`.
#
# ## Why 16:20 and 20:20, New York time, weekdays
#
# Nasdaq's chart feed serves one session — the current or the last — and
# nothing before it, so a session has to be read after it closes and before
# the feed moves on at 04:00 the next morning. 16:20 is twenty minutes after
# the close, once the closing print has settled; 20:20 is a retry that reads
# only the names the first run did not store, which is usually none (one
# request). The schedule is in America/New_York, so it follows daylight saving
# without being edited twice a year.
#
# A holiday needs no calendar here: the feed is still serving the last session,
# which is already stored, so the run costs one request and writes nothing. An
# early close is stored as the session it was; the run is hours after it.
#
# ## Cost
#
# One job covering both times. Cloud Scheduler's first three jobs are free and
# four are in use (two warmers, chatter, news), so this is $0.10 a month. A full
# run is ~520 Nasdaq requests at six a second, ~85 seconds, under the gate the
# rest of the app shares. Firestore: one or two writes a day, ~100 KB each.
#
# ## The token
#
# The same `INGEST_TOKEN` `collect.sh` mints and keeps on the VM. This script
# reads it and never mints one: if there is none, run `./deploy/collect.sh` first.
#
# ## Expiry
#
# A session is kept ten calendar days after its date — what 5D's five sessions
# need across a weekend and a holiday, with slack. Firestore's TTL deletes them — a policy on
# `intradaySessions.expireAt` — so there is no prune job. Enabling a policy
# that is already enabled is a no-op.

set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
# shellcheck source=./config.sh
source deploy/config.sh

JOB=meridian-collect-intraday
HEADER=x-ingest-token
INGEST_PATH=/api/ingest/intraday

# 16:20 and 20:20 New York time, Monday to Friday.
SCHEDULE='20 16,20 * * 1-5'
TIME_ZONE=America/New_York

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
[ -n "$TOKEN" ] || die "No ingest token found. Run ./deploy/collect.sh first; it mints the token every job uses."

# ---- Run one now, if asked --------------------------------------------------

if [ "${1:-}" = "--now" ]; then
	step "Collecting once"
	# A full run is about a minute and a half.
	curl -fsS -X POST "${URL}${INGEST_PATH}" -H "${HEADER}: ${TOKEN}" --max-time 300
	printf '\n'
	exit 0
fi

# ---- Expiry -----------------------------------------------------------------

step "Enabling the ten-day expiry on stored sessions"
gcloud_project firestore fields ttls update expireAt \
	--collection-group=intradaySessions \
	--enable-ttl \
	--async \
	--quiet \
	>/dev/null
info "TTL on intradaySessions.expireAt"

# ---- The job ----------------------------------------------------------------

step "Scheduling the after-the-close intraday collection"

verb=create
headers=--headers
if gcloud_project scheduler jobs describe "$JOB" --location="$REGION" --quiet >/dev/null 2>&1; then
	verb=update
	headers=--update-headers
fi

gcloud_project scheduler jobs "$verb" http "$JOB" \
	--location="$REGION" \
	--schedule="$SCHEDULE" \
	--time-zone="$TIME_ZONE" \
	--uri="${URL}${INGEST_PATH}" \
	--http-method=POST \
	"${headers}=${HEADER}=${TOKEN}" \
	--attempt-deadline=300s \
	--max-retry-attempts=1 \
	--quiet \
	>/dev/null

info "${verb}d ${JOB} → ${INGEST_PATH}"
info "${SCHEDULE} (${TIME_ZONE}), retried once"
