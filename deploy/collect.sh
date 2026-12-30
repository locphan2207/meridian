#!/usr/bin/env bash
#
# The hourly chatter collection.
#
# NOTE: Production now runs this hourly schedule in-process by default
# (`IN_PROCESS_JOBS`, `src/lib/server/jobs.ts`). Keep this script for minting
# or printing `INGEST_TOKEN`, running one manual collection (`--now`), pausing
# (`--off`), resuming (`--on`), or falling back to Cloud Scheduler with
# `IN_PROCESS_JOBS=off`.
#
#   ./deploy/collect.sh                create or update the fallback job, and the token it needs
#   ./deploy/collect.sh --off          pause the Cloud Scheduler job
#   ./deploy/collect.sh --on           resume the Cloud Scheduler job
#   ./deploy/collect.sh --now          run one collection immediately
#   ./deploy/collect.sh --print-token  print the active ingest token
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
# `/api/ingest/social` requires a shared secret because the site is public: it
# serves a terminal anyone can open, so nothing in front of it is checking
# callers and the route has to. This script is the only place that secret is
# minted, and it keeps *both* sides in step on every run — the VM's environment
# (an `env-INGEST_TOKEN` metadata key) and the scheduler's header.
#
# Releases leave it alone. Each environment variable is its own metadata key and
# `release.sh` only writes the ones you pass it, so the token survives every
# deploy. Re-running this script is still safe at any time.
#
# An `INGEST_TOKEN` in the environment or in Secret Manager
# (`meridian-ingest-token`) is taken as already in force on the VM: it is
# neither compared with the VM's metadata nor written to it, so a caller
# without Compute access can run this. (Before, it was pushed to the VM.)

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

# ---- The token --------------------------------------------------------------
#
# Resolve what is already in force (environment, Secret Manager, then VM
# metadata), so re-running this does not invalidate a working scheduler job. If
# there is none anywhere we mint one and set both sides, which is the
# self-heal. Never fatal.

mint() {
	if command -v openssl >/dev/null 2>&1; then
		openssl rand -hex 32
	else
		# /dev/urandom is always there; this is the portable fallback.
		LC_ALL=C tr -dc 'a-f0-9' </dev/urandom | head -c 64
	fi
}

TOKEN="$(ingest_token)"

# Reports what is actually in force; it never mints. A caller exporting the
# output of this needs the token the scheduler is really sending, and printing
# a freshly-invented one would hand them a value nothing accepts.
if [ "${1:-}" = "--print-token" ]; then
	[ -n "$TOKEN" ] || die "No ingest token is set. Run ./deploy/collect.sh first."
	printf '%s\n' "$TOKEN"
	exit 0
fi

MINTED=''
if [ -z "$TOKEN" ]; then
	TOKEN="$(mint)"
	MINTED=yes
	info "minted a new ingest token"
fi

if [ -n "$MINTED" ]; then
	step "Setting the ingest token on ${VM}"
	# One metadata key. The VM restarts the app to pick it up, which takes a
	# few seconds; nothing else in its environment changes.
	vm_set_meta env-INGEST_TOKEN "$TOKEN"
	info "INGEST_TOKEN set"
fi

# ---- Run one now, if asked --------------------------------------------------

if [ "${1:-}" = "--now" ]; then
	step "Collecting once"
	# Retried for a minute, because a token written a moment ago reaches the
	# app only once the VM has restarted it.
	for _ in $(seq 1 12); do
		if curl -fsS -X POST "${URL}${INGEST_PATH}" -H "${HEADER}: ${TOKEN}"; then
			printf '\n'
			exit 0
		fi
		sleep 5
	done
	die "Collection failed. Is the app up? ./deploy/release.sh --verify"
fi

# ---- The job ----------------------------------------------------------------

step "Scheduling the hourly collection"

# `create` takes the header as --headers and `update` only as --update-headers;
# neither accepts the other's.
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
	--attempt-deadline=120s \
	--max-retry-attempts=3 \
	--quiet \
	>/dev/null

info "${verb}d ${JOB} → ${INGEST_PATH}"
info "hourly ${SCHEDULE} UTC, retried up to 3 times"

