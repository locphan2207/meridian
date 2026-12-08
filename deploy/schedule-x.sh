#!/usr/bin/env bash
#
# The X poster's schedule.
#
#   ./deploy/schedule-x.sh          create or update the job (and its token, if X_DISPATCH_TOKEN is set)
#   ./deploy/schedule-x.sh --off    pause it
#   ./deploy/schedule-x.sh --on     resume it
#   ./deploy/schedule-x.sh --now    start one real run immediately (it posts, if X is approved)
#
# The poster itself (`scripts/post/run.mjs`) runs on a GitHub Actions runner,
# not on the VM: the cards need a browser and the X keys stay off the public
# server (`scripts/README.md`, "Why it runs on GitHub Actions"). This job does
# only one thing: it asks GitHub to start that workflow, on time.
#
# ## Why Cloud Scheduler and not GitHub's own cron
#
# GitHub documents scheduled workflows as best-effort. On Monday 7 December
# 2026 it never started the 08:45 and 09:45 New York runs, and started the
# 16:40 and 17:40 ones at 22:10 and 01:54 — each of which then correctly
# posted nothing, being outside its hours. Friday's close run was five hours
# late. The owner's answer (8 December 2026): "Go with google cloud scheduler
# entirely". So `post-x.yml` has no `schedule:`; Cloud Scheduler calls GitHub's
# workflow-dispatch API, and Scheduler fires to the minute.
#
# ## The slots, New York time, weekdays
#
# One cron, `10,45 8,16`, so four runs from one job:
#
# 08:10  the morning's earnings runs: a statement filed overnight or before the
# 08:45  open. `flow`'s hours are 08:00-20:00 (`WINDOWS` in `socialPost.ts`).
#        08:10 is only there because one cron cannot say 08:45 and 16:10 alone;
#        it posts a filed statement half an hour sooner, else nothing.
# 16:10  the close run, right after the close (owner, 8 December 2026): flow,
#        else the day's fallback, the map on a big index day or the Signal
#        Read. `map` and `signals` open at 16:05. It posts the fallback only
#        once SPY's and QQQ's moves are both dated to today, so a big day not
#        yet dated is never taken for a small one (`FALLBACK_SETTLED`).
# 16:45  the backstop: if 16:10 found the figures not in yet, this posts; if
#        16:10 posted, the day's one post is spent and this posts nothing.
#
# Cloud Scheduler takes a time zone, so daylight saving needs no doubled
# crons as GitHub's UTC cron did. A run that fails to start is retried up to
# three times; a retry that also starts is harmless, because the workflow's
# concurrency group serialises runs and the record on `social-state` makes the
# second one a no-op (one post a day, a key is never posted twice).
#
# ## Not a manual run
#
# The dispatch carries `scheduled=true`. Every other `workflow_dispatch` is a
# hand-started run, which `run.mjs` treats as "one more post, whatever the
# day's count" (`--manual`). With `scheduled` the workflow omits `--manual`, so
# this job posts what the schedule always did: at most one a day.
#
# ## The token
#
# GitHub's API needs a token that may start workflows. Create one:
#
#   1. github.com -> Settings -> Developer settings -> Personal access tokens
#      -> Fine-grained tokens -> Generate new token.
#   2. Resource owner: the owner of locphan2207/meridian. Repository access:
#      Only select repositories -> locphan2207/meridian.
#   3. Permissions -> Repository permissions -> Actions: Read and write. Nothing else.
#   4. Pick an expiry. When it expires the dispatch answers 401 and posting
#      stops until a new token is pasted in; put the date in a calendar.
#
# Give it to this script:   X_DISPATCH_TOKEN=github_pat_... ./deploy/schedule-x.sh
# or paste it in the Cloud console (below). The script never prints it.
#
# With no X_DISPATCH_TOKEN a new job is created PAUSED with no Authorization
# header, and the steps to add one are printed. An existing job's headers are
# left alone: `gcloud scheduler jobs update http` has `--update-headers`, which
# merges into the job's headers, and `--headers`, which replaces them all, so
# the script only ever uses `--update-headers` on an update and never wipes a
# token someone pasted in the console.

set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
# shellcheck source=./config.sh
source deploy/config.sh

JOB=meridian-post-x
REPO=locphan2207/meridian
WORKFLOW=post-x.yml
URI="https://api.github.com/repos/${REPO}/actions/workflows/${WORKFLOW}/dispatches"

# 08:10, 08:45, 16:10 and 16:45 New York, Monday to Friday.
SCHEDULE='10,45 8,16 * * 1-5'

# GitHub documents workflow inputs as strings in this API, so the booleans are
# the strings "false" and "true", which a boolean input accepts.
BODY='{"ref":"main","inputs":{"dry_run":"false","scheduled":"true"}}'

# Everything but the Authorization header. Content-Type is explicit because
# Cloud Scheduler sends application/octet-stream when none is given.
STATIC_HEADERS='Accept=application/vnd.github+json,X-GitHub-Api-Version=2022-11-28,User-Agent=meridian-scheduler,Content-Type=application/json'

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
	--now)
		step "Starting one run now"
		warn "this is a real run: it posts to X if X is approved and X_POSTING is not off"
		gcloud scheduler jobs run "$JOB" --location="$REGION" && info "asked GitHub to start Post to X; see Actions"
		exit 0
		;;
	"") ;;
	*) die "Unknown option ${1}. Use --off, --on or --now." ;;
esac

step "Scheduling the X poster"

TOKEN="${X_DISPATCH_TOKEN:-}"
exists=
if gcloud scheduler jobs describe "$JOB" --location="$REGION" >/dev/null 2>&1; then
	exists=yes
fi

args=(
	--location="$REGION"
	--schedule="$SCHEDULE"
	--time-zone=America/New_York
	--uri="$URI"
	--http-method=POST
	--message-body="$BODY"
	--attempt-deadline=30s
	--max-retry-attempts=3
	--min-backoff=30s
	--max-backoff=120s
)

if [ -n "$exists" ]; then
	# Merge, never replace: a token pasted in the console stays.
	headers="$STATIC_HEADERS"
	[ -n "$TOKEN" ] && headers="${headers},Authorization=Bearer ${TOKEN}"
	gcloud scheduler jobs update http "$JOB" "${args[@]}" --update-headers="$headers" >/dev/null
	info "updated ${JOB}"
	[ -n "$TOKEN" ] && info "Authorization header set from X_DISPATCH_TOKEN"
else
	headers="$STATIC_HEADERS"
	[ -n "$TOKEN" ] && headers="${headers},Authorization=Bearer ${TOKEN}"
	gcloud scheduler jobs create http "$JOB" "${args[@]}" --headers="$headers" >/dev/null
	info "created ${JOB}"
	if [ -z "$TOKEN" ]; then
		# A job with no Authorization header would only collect 401s.
		gcloud scheduler jobs pause "$JOB" --location="$REGION" >/dev/null
		warn "${JOB} is PAUSED: it has no GitHub token yet"
		cat <<'STEPS'

    To start posting:
      1. Make the token (steps in the header of deploy/schedule-x.sh): a fine-grained
         GitHub token, locphan2207/meridian only, Actions: Read and write.
      2. Cloud console -> Cloud Scheduler -> meridian-post-x -> Edit -> Configure the
         execution -> Headers: add  Authorization  =  Bearer <the token>  -> Update.
         (Or re-run this script with X_DISPATCH_TOKEN set.)
      3. Resume it:  ./deploy/schedule-x.sh --on
      Posting stops when the token expires; set a reminder.
STEPS
	fi
fi

state="$(gcloud scheduler jobs describe "$JOB" --location="$REGION" --format='value(state)' 2>/dev/null || true)"
info "weekdays 08:10, 08:45, 16:10 and 16:45 New York, retried up to 3 times; job is ${state:-unknown}"
if [ "$state" = PAUSED ] && [ -n "$TOKEN" ]; then
	info "it is paused: ./deploy/schedule-x.sh --on to start it"
fi
