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
# Secret Manager is absent, and that is now a trade rather than a free choice.
#
# Most of what this app holds is not secret: VITE_FINNHUB_KEY is inlined into the
# client bundle and public by design, IDENTITY_PLATFORM_API_KEY identifies the
# project and authorises nothing, and Firestore and Identity Platform
# authenticate through the attached service account with no key file.
#
# STRIPE_SECRET_KEY is the exception — it can move money, and it is carried as a
# Cloud Run environment variable like the rest. That is defensible at this size
# (the variable is readable only by someone who can already `gcloud run services
# describe`, which is someone who could redeploy the service anyway) and it is
# the first thing to move once Secret Manager is enabled here. The webhook secret
# belongs with it.

step "Enabling APIs"
info "this takes a minute the first time"

gcloud services enable \
	run.googleapis.com \
	artifactregistry.googleapis.com \
	cloudbuild.googleapis.com \
	cloudscheduler.googleapis.com \
	logging.googleapis.com \
	monitoring.googleapis.com \
	firestore.googleapis.com \
	identitytoolkit.googleapis.com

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

# The complete permission set. `datastore.user` reads and writes documents and
# cannot administer the database; `firebaseauth.admin` is what mints and
# verifies session cookies and deletes an account. Neither is project-wide
# Editor, which is the whole reason this account exists.
for ROLE in roles/logging.logWriter roles/datastore.user roles/firebaseauth.admin; do
	gcloud projects add-iam-policy-binding "$PROJECT_ID" \
		--member="serviceAccount:${SA}" \
		--role="$ROLE" \
		--condition=None >/dev/null
	info "${ROLE} granted"
done

# ---- 4. Firestore and Identity Platform --------------------------------------

step "Firestore"

if gcloud firestore databases describe --database='(default)' >/dev/null 2>&1; then
	info "already exists"
else
	# THE LOCATION IS PERMANENT. Changing it later means exporting, deleting and
	# reimporting — which is why it is pinned to the service's own region here
	# rather than left to a console default.
	gcloud firestore databases create --location="$REGION"
	info "created in ${REGION}"
fi

# Security rules stay deny-all: only the Admin SDK inside Cloud Run touches this
# database, and the Admin SDK bypasses rules by design. Authorisation lives in
# TypeScript next to the code it protects — see src/lib/server/accounts/.

step "Identity Platform"
info "one manual step remains, because a browser API key cannot be created here:"
cat <<-EOF

	  1. Enable Identity Platform and the Email/Password provider:
	     https://console.cloud.google.com/customer-identity/providers?project=${PROJECT_ID}

	  2. Set the password policy to match the form's promise — minimum length
	     10, at least one non-alphabetic character. The server enforces the same
	     rule in src/lib/domain/account.ts; a policy that disagrees rejects a
	     password the form has just marked as acceptable.

	  3. Copy the Web API key from that page and pass it to release.sh:
	     IDENTITY_PLATFORM_API_KEY=AIza... ./deploy/release.sh --promote

	The key is not a secret. It identifies the project and authorises nothing,
	which is why it is an environment variable rather than a Secret Manager
	entry. Firestore and session cookies authenticate through the service
	account above, with no key file anywhere.

EOF

# ---- Done --------------------------------------------------------------------

step "Bootstrap complete"
cat <<-EOF

    Project   ${PROJECT_ID}
    Region    ${REGION}
    Image     ${IMAGE}
    Runs as   ${SA}

    Next:  ./deploy/release.sh

EOF
