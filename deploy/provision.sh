#!/usr/bin/env bash
#
# Create the VM that serves Meridian, or update its setup in place. Safe to run
# again — every step checks before it creates.
#
#   ./deploy/provision.sh                               first run: the address and the VM
#   DOMAIN=meridian.example.com ./deploy/provision.sh   once DNS returns the address
#   ./deploy/provision.sh                               re-apply deploy/vm/ changes
#   ./deploy/provision.sh --restart                     …and reboot so they apply now
#
# What it makes: a static external address, a firewall rule for 80 and 443, and
# one e2-micro VM on Container-Optimized OS whose setup is deploy/vm/. It does
# not deploy the app — release.sh does that, by writing the image to run into
# this VM's metadata.
#
# Why a VM at all, rather than Cloud Run: deploy/README.md, "Why Compute Engine".

set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
# shellcheck source=./config.sh
source deploy/config.sh

RESTART=0
case "${1:-}" in
	--restart) RESTART=1 ;;
	--help|-h) sed -n '2,15p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
	'') ;;
	*) die "Unknown option: $1" ;;
esac

require_gcloud
gcloud config set project "$PROJECT_ID" >/dev/null 2>&1

# ---- The address ------------------------------------------------------------
#
# Static, so the DNS record pointing at it survives the VM being recreated.

step "Static address: ${ADDRESS_NAME}"

if ! gcloud compute addresses describe "$ADDRESS_NAME" --region="$REGION" >/dev/null 2>&1; then
	gcloud compute addresses create "$ADDRESS_NAME" --region="$REGION" >/dev/null
	info "created"
else
	info "already exists"
fi
IP="$(gcloud compute addresses describe "$ADDRESS_NAME" --region="$REGION" --format='value(address)')"
info "$IP"

# ---- The firewall -----------------------------------------------------------
#
# 80 for Let's Encrypt's challenge and the redirect to HTTPS, 443 for the site
# (UDP too, for HTTP/3). Nothing else is opened: deploys go through metadata,
# so there is no reason for port 22 to be reachable from the internet.

step "Firewall: ${NETWORK_TAG}-https"

if ! gcloud compute firewall-rules describe "${NETWORK_TAG}-https" >/dev/null 2>&1; then
	gcloud compute firewall-rules create "${NETWORK_TAG}-https" \
		--network=default \
		--direction=INGRESS \
		--action=ALLOW \
		--rules=tcp:80,tcp:443,udp:443 \
		--source-ranges=0.0.0.0/0 \
		--target-tags="$NETWORK_TAG" >/dev/null
	info "created"
else
	info "already exists"
fi

# ---- The machine's setup ----------------------------------------------------
#
# cloud-init.yaml with the VM script inlined, so what runs on the machine is
# exactly what is in this commit.

RENDERED="$(mktemp)"
trap 'rm -f "$RENDERED"' EXIT
SCRIPT_B64="$(base64 <deploy/vm/meridian-vm.sh | tr -d '\n')"
sed "s|__MERIDIAN_VM_SH__|${SCRIPT_B64}|" deploy/vm/cloud-init.yaml >"$RENDERED"

if [ -z "$DOMAIN" ] && ! vm_exists; then
	warn "No DOMAIN set. The VM will serve plain HTTP on port 80 until you give it one,"
	warn "and sign-in needs HTTPS. Re-run with DOMAIN=your.domain when DNS is ready."
fi

# ---- The VM -----------------------------------------------------------------

step "VM: ${VM} (${MACHINE_TYPE}, ${ZONE})"

# Guest attributes are how the VM tells release.sh which release it is running
# — a value the machine can write and gcloud can read, with no extra role.

if vm_exists; then
	gcloud compute instances add-metadata "$VM" --zone="$ZONE" \
		--metadata=enable-guest-attributes=TRUE \
		--metadata-from-file=user-data="$RENDERED" >/dev/null
	[ -n "$DOMAIN" ] && vm_set_meta meridian-domain "$DOMAIN"
	info "setup updated"

	if [ "$RESTART" = 1 ]; then
		gcloud compute instances reset "$VM" --zone="$ZONE" >/dev/null
		info "rebooted; the new setup applies as it comes back (about a minute)"
	else
		info "applies at the next boot — run with --restart to apply it now"
		info "(a domain change applies immediately; the VM watches for it)"
	fi
else
	METADATA="google-logging-enabled=true,google-monitoring-enabled=true,enable-guest-attributes=TRUE"
	[ -n "$DOMAIN" ] && METADATA="${METADATA},meridian-domain=${DOMAIN}"

	# Container-Optimized OS: Docker preinstalled, a read-only root, and
	# automatic OS updates — the upkeep a VM would otherwise hand back to you.
	gcloud compute instances create "$VM" \
		--zone="$ZONE" \
		--machine-type="$MACHINE_TYPE" \
		--image-family=cos-stable \
		--image-project=cos-cloud \
		--boot-disk-size=20GB \
		--boot-disk-type=pd-standard \
		--service-account="$SA" \
		--scopes=cloud-platform \
		--address="$IP" \
		--tags="$NETWORK_TAG" \
		--shielded-secure-boot \
		--shielded-vtpm \
		--shielded-integrity-monitoring \
		--metadata="$METADATA" \
		--metadata-from-file=user-data="$RENDERED" >/dev/null
	info "created"
fi

# ---- Done -------------------------------------------------------------------

DOMAIN_NOW="$(site_domain)"

step "Provisioned"
cat <<-EOF

    VM        ${VM} in ${ZONE}
    Address   ${IP}
    Domain    ${DOMAIN_NOW:-(none yet)}

EOF

if [ -n "$DOMAIN_NOW" ]; then
	cat <<-EOF
	    Point DNS at the address, if you have not already:

	      ${DOMAIN_NOW}.   A   ${IP}

	    Caddy requests the certificate once that record resolves.

	EOF
else
	cat <<-EOF
	    Add an A record for your domain pointing at ${IP}. Once a public
	    resolver returns it, give the VM the domain:

	      curl -s 'https://dns.google/resolve?name=your.domain&type=A'
	      DOMAIN=your.domain $0

	    Waiting for DNS first keeps Caddy's certificate request from failing
	    and being rate-limited by Let's Encrypt.

	EOF
fi

cat <<-EOF
    Next:  IDENTITY_PLATFORM_API_KEY=AIza... ./deploy/release.sh

EOF
