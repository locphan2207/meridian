#!/usr/bin/env bash
#
# The congressional trades collection: the House's periodic transaction
# reports, read into the store for the Politicians tab.
#
# NOTE: Production now runs this 08:20 / 20:20 ET daily schedule in-process by
# default (`IN_PROCESS_JOBS`, `src/lib/server/jobs.ts`). Keep this script for
# enabling Firestore TTL policies, running manual collections (`--now`,
# `--backfill`), pausing (`--off`), resuming (`--on`), or falling back to Cloud
# Scheduler with `IN_PROCESS_JOBS=off`.
#
#   ./deploy/collect-politicians.sh             create or update the fallback job, and the TTL policies
#   ./deploy/collect-politicians.sh --off       pause the Cloud Scheduler job
#   ./deploy/collect-politicians.sh --on        resume the Cloud Scheduler job
#   ./deploy/collect-politicians.sh --now       run one collection immediately
#   ./deploy/collect-politicians.sh --backfill  run collections until nothing is left to read
#
# The fourth sibling of `collect.sh`, and the same kind of job: Cloud
# Scheduler calling a guarded write endpoint, `/api/ingest/politicians`, with
# the shared secret in `x-ingest-token`.
#
# ## Why 08:20 and 20:20, New York time, every day
#
# The Clerk regenerates its yearly index about once a day, and a filing
# reaches it about a day after its filing date, so twice a day keeps a filing
# at most half a day behind the index for a dataset that is a day behind
# already (`design/politicians.md`, section 8). Every day, because the index
# is regenerated on weekends too. A run that finds nothing new is one
# conditional request (`If-Modified-Since`, which the Clerk honours) and
# writes nothing. The schedule is in America/New_York, so it follows daylight
# saving without being edited.
#
# ## The backfill
#
# A run reads at most forty PDFs, oldest filing date first, so the first
# runs on a fresh store drain the six months the store keeps — about 275
# filings, seven runs of fifteen to twenty seconds each, measured 1 November
# 2026. `--backfill` calls the route until its report says the backlog is
# empty; the scheduled job would get there on its own in three and a half
# days.
#
# ## Cost
#
# One job covering both times: the sixth Cloud Scheduler job (two warmers and
# three collectors before it), $0.10 a month — the owner's decision of 1
# November 2026 ("a fifth scheduled job" then counted the collectors' kind). The Clerk: 1–3 requests a normal run, forty PDFs at two a
# second at most, under the Clerk's gate. Firestore: under thirty writes a
# day, a few hundred during the backfill.
#
# ## The token
#
# The same `INGEST_TOKEN` `collect.sh` mints and keeps on the VM. This script
# reads it and never mints one: if there is none, run `./deploy/collect.sh` first.
#
# ## Expiry
#
# Filings are kept six months after their filing date (the owner's decision).
# Firestore's TTL deletes them — a policy on `expireAt` for `congressFilings`,
# `congressMonths`, `congressMemberYears` and `congressMembers` — so there is
# no prune job. `congressLedger` has no `expireAt` and no policy: it is the
# cursor, and prunes its own ids. Enabling a policy that is already enabled is
# a no-op.

set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
# shellcheck source=./config.sh
source deploy/config.sh

JOB=meridian-collect-politicians
HEADER=x-ingest-token
INGEST_PATH=/api/ingest/politicians

# 08:20 and 20:20 New York time, every day.
SCHEDULE='20 8,20 * * *'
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

collect_once() {
	# Forty PDFs at two a second, and their parsing: well under a minute.
	curl -fsS -X POST "${URL}${INGEST_PATH}" -H "${HEADER}: ${TOKEN}" --max-time 300
}

# ---- Run one now, or until drained, if asked --------------------------------

if [ "${1:-}" = "--now" ]; then
	step "Collecting once"
	collect_once
	printf '\n'
	exit 0
fi

if [ "${1:-}" = "--backfill" ]; then
	step "Collecting until the backlog is empty"
	for run in $(seq 1 30); do
		report="$(collect_once)"
		backlog="$(printf '%s' "$report" | grep -o '"backlog":[0-9]*' | head -1 | cut -d: -f2)"
		info "run ${run}: backlog ${backlog:-?}"
		[ "${backlog:-1}" = "0" ] && exit 0
	done
	die "Still a backlog after 30 runs; the last report: ${report}"
fi

# ---- Expiry -----------------------------------------------------------------

step "Enabling the six-month expiry on stored filings"
for group in congressFilings congressMonths congressMemberYears congressMembers; do
	gcloud_project firestore fields ttls update expireAt \
		--collection-group="$group" \
		--enable-ttl \
		--async \
		--quiet \
		>/dev/null
	info "TTL on ${group}.expireAt"
done

# ---- The job ----------------------------------------------------------------

step "Scheduling the twice-daily congressional trades collection"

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
