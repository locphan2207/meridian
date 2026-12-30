#!/usr/bin/env bash
#
# Two Cloud Scheduler jobs that keep the cache warm during market hours.
#
# NOTE: Production now runs both warmers in-process by default
# (`IN_PROCESS_JOBS`, `src/lib/server/jobs.ts`). Keep this script for pausing
# (`--off`), resuming (`--on`), or falling back to Cloud Scheduler when running
# with `IN_PROCESS_JOBS=off`.
#
#   ./deploy/warm.sh          create or update the fallback Cloud Scheduler jobs
#   ./deploy/warm.sh --off    pause them
#   ./deploy/warm.sh --on     resume them
#
# No new endpoint and no code: these hit the public routes, which go through
# the same `cached()` path everything else uses. Warming is just traffic.
#
# The effect is that nobody ever pays for the universe read — roughly a
# megabyte and about a second — because by the time a browser asks, the answer
# is already sitting in the process it lands on.
#
# A warm request reaches the one process there is. On the single VM that is
# the whole fleet, so this covers everything. If Meridian ever runs on more than
# one machine it stops doing so, which is the point at which a shared L2 cache
# starts being worth its cost — and not before.

set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
# shellcheck source=./config.sh
source deploy/config.sh

require_gcloud
gcloud config set project "$PROJECT_ID" >/dev/null 2>&1

JOBS=(meridian-warm-overview meridian-warm-universe)

case "${1:-}" in
	--off)
		for job in "${JOBS[@]}"; do
			gcloud scheduler jobs pause "$job" --location="$REGION" && info "paused ${job}"
		done
		exit 0
		;;
	--on)
		for job in "${JOBS[@]}"; do
			gcloud scheduler jobs resume "$job" --location="$REGION" && info "resumed ${job}"
		done
		exit 0
		;;
esac

URL="$(site_url)" || true
[ -n "$URL" ] || die "No site yet. Run ./deploy/provision.sh and ./deploy/release.sh first."

# Weekdays, 09:00–16:59 New York. The time zone is given as a name rather than
# a computed UTC window so the schedule follows the market across daylight
# saving instead of drifting an hour twice a year.
SCHEDULE='*/1 9-16 * * 1-5'
TZ_NAME='America/New_York'

upsert() {
	local name="$1" path="$2"
	local verb=create
	gcloud scheduler jobs describe "$name" --location="$REGION" >/dev/null 2>&1 && verb=update

	gcloud scheduler jobs "$verb" http "$name" \
		--location="$REGION" \
		--schedule="$SCHEDULE" \
		--time-zone="$TZ_NAME" \
		--uri="${URL}${path}" \
		--http-method=GET \
		--attempt-deadline=60s >/dev/null

	info "${verb}d ${name} → ${path}"
}

step "Scheduling cache warmers"
upsert meridian-warm-overview /api/overview
upsert meridian-warm-universe /api/universe

info "weekdays ${SCHEDULE} ${TZ_NAME}"
info "Cloud Scheduler's first three jobs are free; this uses two."
