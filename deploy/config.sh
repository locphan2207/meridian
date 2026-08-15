#!/usr/bin/env bash
#
# Shared settings. Sourced by `bootstrap.sh` and `release.sh`; not run directly.
#
# Every value can be overridden from the environment, so CI can set PROJECT_ID
# without editing a tracked file:
#
#   PROJECT_ID=meridian-staging ./deploy/release.sh

# ---- The two you choose -----------------------------------------------------

PROJECT_ID="${PROJECT_ID:-meridian-prod}"

# Region is close to permanent. Firestore's location cannot be changed after
# the database is created, and it should sit alongside the service — so this is
# effectively chosen once, for the life of the project. us-central1 is also the
# right latency call: every upstream is US-hosted.
REGION="${REGION:-us-central1}"

# ---- Derived ----------------------------------------------------------------

REPO="${REPO:-meridian}"
SERVICE="${SERVICE:-meridian-web}"
SA_NAME="${SA_NAME:-meridian-run}"

SA="${SA_NAME}@${PROJECT_ID}.iam.gserviceaccount.com"
IMAGE="${REGION}-docker.pkg.dev/${PROJECT_ID}/${REPO}/${SERVICE}"

# ---- Output helpers ---------------------------------------------------------

if [ -t 1 ]; then
	_dim=$'\033[2m'; _bold=$'\033[1m'; _cyan=$'\033[36m'
	_amber=$'\033[33m'; _red=$'\033[31m'; _off=$'\033[0m'
else
	_dim=''; _bold=''; _cyan=''; _amber=''; _red=''; _off=''
fi

step() { printf '\n%s==>%s %s%s%s\n' "$_cyan" "$_off" "$_bold" "$1" "$_off"; }
info() { printf '    %s%s%s\n' "$_dim" "$1" "$_off"; }
warn() { printf '%s  ! %s%s\n' "$_amber" "$1" "$_off"; }
die()  { printf '%s  ✗ %s%s\n' "$_red" "$1" "$_off" >&2; exit 1; }

require_gcloud() {
	command -v gcloud >/dev/null 2>&1 \
		|| die "gcloud is not installed. https://cloud.google.com/sdk/docs/install"

	gcloud auth list --filter=status:ACTIVE --format='value(account)' 2>/dev/null | grep -q . \
		|| die "Not signed in. Run: gcloud auth login"
}
