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

if ! gcloud billing projects describe "$PROJECT_ID" \
	--format='value(billingEnabled)' 2>/dev/null | grep -qi true; then
	warn "Billing does not appear to be enabled. Creating the VM will fail."
	info "gcloud billing projects link ${PROJECT_ID} --billing-account=<ACCOUNT_ID>"
fi

# ---- 1. APIs -----------------------------------------------------------------
#
# Secret Manager is absent, and that is now a trade rather than a free choice.
#
# Most of what this app holds is not secret: IDENTITY_PLATFORM_API_KEY
# identifies the project and authorises nothing, and Firestore and Identity
# Platform authenticate through the attached service account with no key file.
#
# STRIPE_SECRET_KEY is the exception — it can move money, and it is carried as a
# VM metadata key (`env-STRIPE_SECRET_KEY`) like the rest. That is defensible at
# this size (the value is readable only by someone who can already
# `gcloud compute instances describe`, which is someone who could redeploy the
# VM anyway, and by code running on the VM, which is only ours) and it is the
# first thing to move once Secret Manager is enabled here. The webhook secret
# belongs with it.

step "Enabling APIs"
info "this takes a minute the first time"

gcloud services enable \
	compute.googleapis.com \
	artifactregistry.googleapis.com \
	cloudbuild.googleapis.com \
	cloudscheduler.googleapis.com \
	logging.googleapis.com \
	monitoring.googleapis.com \
	firestore.googleapis.com \
	identitytoolkit.googleapis.com \
	iamcredentials.googleapis.com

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

gcloud_project artifacts repositories set-cleanup-policies "$REPO" \
	--location="$REGION" \
	--policy=deploy/ar-cleanup-policy.json \
	--quiet >/dev/null
info "cleanup policy applied (keep latest 3, delete older/untagged)"

# Cloud Build uploads source archives into gs://${PROJECT_ID}_cloudbuild on the
# first build. Once the bucket exists, expire tarballs after 7 days and disable
# soft delete so deleted archives do not linger as billable storage.
CLOUDBUILD_BUCKET="gs://${PROJECT_ID}_cloudbuild"
step "Cloud Build bucket: ${CLOUDBUILD_BUCKET}"

if gcloud_project storage buckets describe "$CLOUDBUILD_BUCKET" --quiet >/dev/null 2>&1; then
	gcloud_project storage buckets update "$CLOUDBUILD_BUCKET" \
		--lifecycle-file=deploy/cloudbuild-lifecycle.json \
		--soft-delete-duration=0 \
		--quiet >/dev/null
	info "lifecycle (7d delete) and soft-delete=0 applied"
else
	info "does not exist yet — created on first Cloud Build run; re-run ./deploy/bootstrap.sh afterwards, or run:"
	info "gcloud storage buckets update ${CLOUDBUILD_BUCKET} --project=${PROJECT_ID} --lifecycle-file=deploy/cloudbuild-lifecycle.json --soft-delete-duration=0 --quiet"
fi

# ---- 3. Service account ------------------------------------------------------
#
# A dedicated account, and that is the point. A VM's default is the Compute
# Engine default service account, which carries project-wide Editor — it should
# never run a public service. The VM runs as this one instead, with only the
# roles below. (The name says "run" because the app ran on Cloud Run first;
# renaming it would mean re-granting everything for no gain.)

step "Service account: ${SA_NAME}"

if gcloud iam service-accounts describe "$SA" >/dev/null 2>&1; then
	info "already exists"
else
	gcloud iam service-accounts create "$SA_NAME" \
		--display-name="Meridian web server"
	info "created"
fi

# The complete permission set. `datastore.user` reads and writes documents and
# cannot administer the database; `firebaseauth.admin` is what mints and
# verifies session cookies and deletes an account; `artifactregistry.reader`
# lets the VM pull the image it runs; the log and metric writers are how the
# VM's logs and graphs reach Cloud Logging and Monitoring. None is project-wide
# Editor, which is the whole reason this account exists.
for ROLE in \
	roles/logging.logWriter \
	roles/monitoring.metricWriter \
	roles/datastore.user \
	roles/firebaseauth.admin \
	roles/artifactregistry.reader; do
	gcloud projects add-iam-policy-binding "$PROJECT_ID" \
		--member="serviceAccount:${SA}" \
		--role="$ROLE" \
		--condition=None >/dev/null
	info "${ROLE} granted"
done

# Token Creator on *itself*, not on the project: the Admin SDK signs a custom
# token through the IAM Credentials API's signBlob as this account, and the
# server exchanges it for the ID token Identity Platform asks for before it
# sends a confirm or change-email mail (#328). Bound on the account, so it can
# sign as itself and as no other.
gcloud iam service-accounts add-iam-policy-binding "$SA" \
	--member="serviceAccount:${SA}" \
	--role=roles/iam.serviceAccountTokenCreator >/dev/null
info "roles/iam.serviceAccountTokenCreator granted on ${SA_NAME} itself"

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

# Security rules stay deny-all: only the Admin SDK on our server touches this
# database, and the Admin SDK bypasses rules by design. Authorisation lives in
# TypeScript next to the code it protects — see src/lib/server/accounts/.

step "Identity Platform"
info "one manual step remains, because a browser API key cannot be created here:"
cat <<-EOF

	  1. Enable Identity Platform and the Email/Password provider:
	     https://console.cloud.google.com/customer-identity/providers?project=${PROJECT_ID}
	     Check the console's project picker says ${PROJECT_ID} first: the
	     link sets it, but the console can switch back to the last project.

	  2. Set the password policy. The console has no option for "one of them
	     not a letter", so set the length here and leave that half to the
	     server (src/lib/domain/account.ts):

	     curl -X PATCH \\
	       -H "Authorization: Bearer \$(gcloud auth print-access-token)" \\
	       -H "x-goog-user-project: ${PROJECT_ID}" \\
	       -H 'Content-Type: application/json' \\
	       'https://identitytoolkit.googleapis.com/admin/v2/projects/${PROJECT_ID}/config?updateMask=passwordPolicyConfig' \\
	       -d '{"passwordPolicyConfig":{"passwordPolicyEnforcementState":"ENFORCE","passwordPolicyVersions":[{"customStrengthOptions":{"minPasswordLength":10}}]}}'

	     Nothing stricter: a policy that wants more than the form rejects a
	     password the form has just marked as acceptable. Once the site has
	     its domain, point the reset mail at its /reset page so a reset is
	     held to the whole rule too: deploy/README.md has the command.

	  3. Copy the Web API key from that page and pass it to the first release:
	     IDENTITY_PLATFORM_API_KEY=AIza... ./deploy/release.sh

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

    Next:  DOMAIN=your.domain ./deploy/provision.sh

EOF
