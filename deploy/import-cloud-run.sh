#!/usr/bin/env bash
#
# One-time move from the old Cloud Run service to the VM.
#
#   ./deploy/import-cloud-run.sh            copy its environment onto the VM
#   ./deploy/import-cloud-run.sh --delete   delete the Cloud Run service, once
#                                           the VM is serving and DNS points at it
#
# Copies the variables that matter — the Identity Platform key, the ingest token
# and the four Stripe settings — from the running Cloud Run service into the
# VM's metadata, so the first release on the VM needs nothing re-entered and the
# scheduler's token keeps working. Values already on the VM are left alone.
#
# Needed once, by a project that was deployed before the move to Compute
# Engine. A fresh project never had a Cloud Run service and can skip it.

set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
# shellcheck source=./config.sh
source deploy/config.sh

require_gcloud
gcloud config set project "$PROJECT_ID" >/dev/null 2>&1

if [ "${1:-}" = "--delete" ]; then
	step "Deleting Cloud Run service ${SERVICE}"
	warn "Only do this once the VM serves the site and DNS points at it."
	gcloud run services delete "$SERVICE" --region="$REGION"
	exit 0
fi

vm_exists || die "No VM yet. Run: DOMAIN=your.domain ./deploy/provision.sh"

SERVICE_JSON="$(gcloud run services describe "$SERVICE" --region="$REGION" --format=json 2>/dev/null)" \
	|| die "No Cloud Run service ${SERVICE} in ${REGION}. Nothing to import."

# One value from the service's environment, or nothing.
run_env() {
	printf '%s' "$SERVICE_JSON" \
		| tr -d ' \n' \
		| grep -o "\"name\":\"$1\",\"value\":\"[^\"]*\"" \
		| head -1 \
		| sed 's/.*"value":"//; s/"$//' || true
}

step "Copying the environment from Cloud Run to ${VM}"

ARGS=()
for var in IDENTITY_PLATFORM_API_KEY INGEST_TOKEN STRIPE_SECRET_KEY STRIPE_WEBHOOK_SECRET STRIPE_PRICE_PRO PUBLIC_TRADINGVIEW_CHART; do
	value="$(run_env "$var")"
	if [ -z "$value" ]; then
		info "${var}: not set on Cloud Run"
	elif [ -n "$(vm_meta "env-${var}")" ]; then
		info "${var}: already on the VM, left as it is"
	else
		ARGS+=("env-${var}" "$value")
		info "${var}: copied"
	fi
done

# SITE_URL is not copied: it named the Cloud Run URL or the old domain, and
# release.sh defaults it to the VM's own domain.

if [ "${#ARGS[@]}" -gt 0 ]; then
	vm_set_meta "${ARGS[@]}"
fi

cat <<-EOF

    Next:
      1. ./deploy/release.sh             first release on the VM; it stops at
                                          the DNS check, which is expected
      2. Point DNS at the VM (provision.sh printed the address), then
         ./deploy/release.sh --verify
      3. ./deploy/warm.sh && ./deploy/collect.sh
                                          repoint the scheduler at the new site
      4. In Stripe, edit the existing webhook endpoint's URL to
         https://$(site_domain)/api/billing/webhook — editing keeps its
         signing secret; a new endpoint would need STRIPE_WEBHOOK_SECRET again
      5. ./deploy/import-cloud-run.sh --delete

EOF
