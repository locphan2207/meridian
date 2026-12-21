#!/usr/bin/env bash
#
# Shared settings. Sourced by every script in deploy/; not run directly.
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

# The site's hostname. Caddy on the VM gets an HTTPS certificate for it, which
# needs an A record pointing at the VM's address — provision.sh prints both.
# Once set it is kept in the VM's metadata, so later runs can leave it unset.
DOMAIN="${DOMAIN:-}"

# ---- The server -------------------------------------------------------------
#
# One small VM. The reasons it is a VM and not Cloud Run, and why this size, are
# in deploy/README.md under "Why Compute Engine".

ZONE="${ZONE:-${REGION}-a}"
VM="${VM:-meridian-web}"
MACHINE_TYPE="${MACHINE_TYPE:-e2-small}"
ADDRESS_NAME="${ADDRESS_NAME:-meridian-web-ip}"
NETWORK_TAG="${NETWORK_TAG:-meridian-web}"

# ---- Derived ----------------------------------------------------------------

REPO="${REPO:-meridian}"
SERVICE="${SERVICE:-meridian-web}"
# Named when the app ran on Cloud Run. Kept rather than renamed, because a new
# account would mean re-granting every role and re-checking every binding.
SA_NAME="${SA_NAME:-meridian-run}"

SA="${SA_NAME}@${PROJECT_ID}.iam.gserviceaccount.com"
IMAGE="${REGION}-docker.pkg.dev/${PROJECT_ID}/${REPO}/${SERVICE}"

# ---- gcloud auth and project helpers ----------------------------------------
#
# Supports three auth modes:
#   1. Token auth (CLOUDSDK_AUTH_ACCESS_TOKEN_FILE or CLOUDSDK_AUTH_ACCESS_TOKEN),
#      where `gcloud auth list` is empty and project-scoped calls need
#      `--billing-project` without touching global `billing/quota_project`.
#   2. Service account activated via MERIDIAN_RELEASE_KEY.
#   3. Interactive `gcloud auth login` on a developer laptop.

gcloud_uses_token_auth() {
	{ [ -n "${CLOUDSDK_AUTH_ACCESS_TOKEN_FILE:-}" ] && [ -r "$CLOUDSDK_AUTH_ACCESS_TOKEN_FILE" ]; } \
		|| [ -n "${CLOUDSDK_AUTH_ACCESS_TOKEN:-}" ]
}

gcloud_has_auth() {
	gcloud_uses_token_auth \
		|| gcloud auth list --filter=status:ACTIVE --format='value(account)' 2>/dev/null | grep -q .
}

gcloud_project() {
	if gcloud_uses_token_auth; then
		gcloud --project="$PROJECT_ID" --billing-project="$PROJECT_ID" "$@"
	else
		gcloud --project="$PROJECT_ID" "$@"
	fi
}

# ---- The VM's metadata ------------------------------------------------------
#
# Releases are metadata writes; deploy/vm/meridian-vm.sh on the VM watches for
# them. `meridian-image` is what to run, `meridian-domain` what to serve, and
# each environment variable is its own `env-NAME` key, so changing one never
# touches the rest.

vm_exists() {
	gcloud_project compute instances describe "$VM" --zone="$ZONE" >/dev/null 2>&1
}

# One metadata value, or nothing.
vm_meta() {
	gcloud_project compute instances describe "$VM" --zone="$ZONE" \
		--format="value(metadata.items.$1)" 2>/dev/null || true
}

# Writes values through files, so a value containing a comma, a colon or an
# equals sign — a URL, a Stripe key — reaches the VM exactly as given.
#
#   vm_set_meta key1 value1 [key2 value2 …]
vm_set_meta() {
	local dir args=() key
	dir="$(mktemp -d)"
	while [ "$#" -ge 2 ]; do
		key="$1"
		printf '%s' "$2" >"${dir}/${key}"
		args+=("${key}=${dir}/${key}")
		shift 2
	done
	local IFS=,
	gcloud_project compute instances add-metadata "$VM" --zone="$ZONE" \
		--metadata-from-file="${args[*]}" >/dev/null
	rm -rf "$dir"
}

site_domain() {
	if [ -n "$DOMAIN" ]; then printf '%s' "$DOMAIN"; else vm_meta meridian-domain; fi
}

site_url() {
	local domain
	domain="$(site_domain)"
	[ -n "$domain" ] && printf 'https://%s' "$domain"
}

# ---- Secrets ----------------------------------------------------------------

# Latest version of a Secret Manager secret, or nothing.
secret_val() {
	gcloud_project secrets versions access latest --secret="$1" --quiet 2>/dev/null || true
}

# Shared ingest token, resolved in order: caller's environment, Secret Manager
# (`meridian-ingest-token`), then the VM's `env-INGEST_TOKEN` metadata.
ingest_token() {
	if [ -n "${INGEST_TOKEN:-}" ]; then
		printf '%s' "$INGEST_TOKEN"
		return 0
	fi
	local val
	val="$(secret_val meridian-ingest-token)"
	if [ -n "$val" ]; then
		printf '%s' "$val"
		return 0
	fi
	vm_meta env-INGEST_TOKEN
}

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

	gcloud_has_auth \
		|| die "Not signed in. Run: gcloud auth login"
}
