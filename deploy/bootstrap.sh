#!/usr/bin/env bash
#
# One-time project setup. Safe to run again — every step checks before it
# creates, so a partial run can simply be repeated.
#
#   ./deploy/bootstrap.sh
#
# What this does NOT do: create the Google Cloud project, or attach a billing
# account. Both need a human with a payment method, and both are things you
# want to do consciously rather than have a script do on your behalf. If the
# project doesn't exist yet, this tells you the two commands to run.

set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
# shellcheck source=./config.sh
source deploy/config.sh

require_gcloud

# ---- 0. The project must exist and be paying ---------------------------------

step "Checking project ${PROJECT_ID}"

if ! gcloud projects describe "$PROJECT_ID" >/dev/null 2>&1; then
	warn "Project '${PROJECT_ID}' does not exist, or you cannot see it."
	cat <<-EOF

	    Create it, then attach billing:

	      gcloud projects create ${PROJECT_ID} --name="Meridian"
	      gcloud billing accounts list
	      gcloud billing projects link ${PROJECT_ID} --billing-account=<ACCOUNT_ID>

	    Then run this script again. If you meant a different project, set it:

	      PROJECT_ID=your-project ./deploy/bootstrap.sh

	EOF
	exit 1
fi

gcloud config set project "$PROJECT_ID" >/dev/null 2>&1
info "ok"

if ! gcloud beta billing projects describe "$PROJECT_ID" \
	--format='value(billingEnabled)' 2>/dev/null | grep -qi true; then
	warn "Billing does not appear to be enabled. Cloud Run deploys will fail."
	info "gcloud billing projects link ${PROJECT_ID} --billing-account=<ACCOUNT_ID>"
fi

# ---- 1. APIs -----------------------------------------------------------------
#
# Secret Manager is deliberately absent. There are no runtime secrets in this
# phase: the one key the app can take (VITE_FINNHUB_KEY) is inlined into the
# client bundle at build time and is public by design, and Firestore and
# Identity Platform will authenticate through the attached service account with
# no key file. Enable it when an email provider appears alongside alerts.

step "Enabling APIs"
info "this takes a minute the first time"

gcloud services enable \
	run.googleapis.com \
	artifactregistry.googleapis.com \
	cloudbuild.googleapis.com \
	cloudscheduler.googleapis.com \
	logging.googleapis.com \
	monitoring.googleapis.com

# ---- 2. Image registry -------------------------------------------------------

step "Artifact Registry: ${REPO}"

if gcloud artifacts repositories describe "$REPO" --location="$REGION" >/dev/null 2>&1; then
	info "already exists"
else
	gcloud artifacts repositories create "$REPO" \
		--repository-format=docker \
		--location="$REGION" \
		--description="Meridian container images"
	info "created"
fi

# ---- 3. Service account ------------------------------------------------------
#
# Created empty, and that is the point. Cloud Run's default is the Compute
# Engine service account, which carries project-wide Editor — it should never
# run a public service. Creating a dedicated one now means the Firestore and
# Identity Platform roles land on *this* account in phase 2 instead.

step "Service account: ${SA_NAME}"

if gcloud iam service-accounts describe "$SA" >/dev/null 2>&1; then
	info "already exists"
else
	gcloud iam service-accounts create "$SA_NAME" \
		--display-name="Meridian Cloud Run service"
	info "created"
fi

# The complete permission set for this phase. The app talks to four public HTTP
# endpoints and nothing inside Google Cloud.
gcloud projects add-iam-policy-binding "$PROJECT_ID" \
	--member="serviceAccount:${SA}" \
	--role="roles/logging.logWriter" \
	--condition=None >/dev/null
info "roles/logging.logWriter granted"

# ---- Done --------------------------------------------------------------------

step "Bootstrap complete"
cat <<-EOF

    Project   ${PROJECT_ID}
    Region    ${REGION}
    Image     ${IMAGE}
    Runs as   ${SA}

    Next:  ./deploy/release.sh

EOF
