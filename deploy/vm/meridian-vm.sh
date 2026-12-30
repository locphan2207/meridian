#!/usr/bin/env bash
#
# Runs ON the VM. Everything Meridian's server needs from the machine, driven by
# the VM's own metadata, so deploying never needs SSH.
#
#   meridian-vm.sh prepare-app   write the env file, log in to the registry,
#                                pull the image (systemd ExecStartPre)
#   meridian-vm.sh run-app       run the app container in the foreground
#   meridian-vm.sh report-app    once it answers, say which release it is
#                                (systemd ExecStartPost)
#   meridian-vm.sh prepare-caddy write the Caddyfile, open ports 80/443
#   meridian-vm.sh run-caddy     run Caddy in the foreground
#   meridian-vm.sh watch         restart the app when its metadata changes
#
# `cloud-init.yaml` installs this as /etc/meridian/vm.sh and three systemd units
# call it. Nothing here is specific to Container-Optimized OS except that it
# expects Docker, curl and sha256sum, which COS ships.
#
# ## What the metadata holds
#
#   meridian-image    the image to run, with its tag      (release.sh writes it)
#   meridian-release  an id for each release              (release.sh writes it)
#   meridian-domain   the site's hostname, for HTTPS      (provision.sh writes it)
#   env-NAME          one environment variable each       (release.sh, collect.sh)
#
# One key per variable rather than one blob, so a release can change one value
# with `gcloud compute instances add-metadata` and every other value stays as it
# was. The Cloud Run setup this replaced used `--set-env-vars`, which replaced
# the whole environment, and three of its traps existed only because of that.
#
# And one thing flows back: the guest attribute `meridian/release` is the id of
# the release the VM is serving, written once the app answers on its own port.
# That is what release.sh waits for — not the public URL, which until DNS points
# here is some other server, and during a restart is still the old release.
#
# ## Why a watcher instead of SSH
#
# The metadata server can hold a request open until something changes. `watch`
# sits on that, and when anything the app starts from changes — the image, the
# domain, any `env-*` key — it restarts the app, which re-reads them all. A new
# domain restarts Caddy too, for its certificate. So `release.sh` deploys by
# writing metadata and never needs a shell on the machine, an open port 22, or
# a key.

set -euo pipefail

# Overridable so the test harness can point this at a fake metadata server and
# a stub systemctl. On the VM both are the real thing.
MD="${MD:-http://metadata.google.internal/computeMetadata/v1}"
STATE="${STATE:-/var/lib/meridian}"
SYSTEMCTL="${SYSTEMCTL:-systemctl}"

# The app listens here inside the Docker network; only Caddy reaches it.
APP_PORT=3000
NETWORK=meridian
CADDY_IMAGE=caddy:2.10

# `md PATH [curl args…]`
md() {
	local path="$1"
	shift
	curl -sf -H 'Metadata-Flavor: Google' "$@" "${MD}/${path}"
}
attr() { md "instance/attributes/$1"; }
attr_keys() { md 'instance/attributes/' | tr -d '\r'; }

log() { printf 'meridian-vm: %s\n' "$*" >&2; }

# ---- The app -----------------------------------------------------------------

# The environment the app starts with: fixed values, then every `env-*` key.
#
# A key that cannot be read fails the start rather than being skipped, and
# systemd tries again in five seconds. Skipping would start the app without it,
# and for most keys that is not a crash but a quieter wrong — a deployment
# missing its Stripe key is one where nothing is gated.
write_env() {
	local project domain keys
	project="$(md project/project-id)" || { log 'cannot read the project id'; return 1; }
	keys="$(attr_keys)" || { log 'cannot list the metadata'; return 1; }
	domain="$(attr meridian-domain || true)"

	mkdir -p "$STATE"
	local tmp="${STATE}/app.env.tmp"
	(
		umask 077
		{
			echo "PORT=${APP_PORT}"
			# The image sets this too. Stated here as well because the
			# accounts and billing layers refuse their in-memory drivers only
			# under it, and that refusal must not hang on a Dockerfile line.
			echo 'NODE_ENV=production'
			# Caddy terminates TLS and forwards plain HTTP. These two tell
			# adapter-node to trust its headers for the scheme and the
			# visitor's address; without them every Secure cookie fails and
			# every rate limit buckets the whole internet as one client.
			echo 'PROTOCOL_HEADER=x-forwarded-proto'
			echo 'ADDRESS_HEADER=x-forwarded-for'
			echo 'BODY_SIZE_LIMIT=1M'
			echo "GOOGLE_CLOUD_PROJECT=${project}"

			# Where Stripe returns a customer to: the domain this machine
			# serves, unless `env-SITE_URL` says otherwise. Derived here rather
			# than stored, so changing the domain cannot leave checkout
			# pointing at the old one.
			if [ -n "$domain" ] && ! grep -qx env-SITE_URL <<<"$keys"; then
				echo "SITE_URL=https://${domain}"
			fi

			# Keep V8's old-space bounded so Node collects before pushing the
			# container into Docker's --memory cap (leaving headroom for COS,
			# Caddy and dockerd on small VMs). Overridable via env-NODE_OPTIONS.
			if ! grep -qx env-NODE_OPTIONS <<<"$keys"; then
				echo 'NODE_OPTIONS=--max-old-space-size=384'
			fi

			local key value
			while IFS= read -r key; do
				case "$key" in env-*) ;; *) continue ;; esac
				value="$(attr "$key")" || { log "cannot read ${key}"; exit 1; }
				# docker --env-file takes each line literally; a newline would
				# split one value into two variables.
				case "$value" in *$'\n'*) log "${key} has more than one line"; exit 1 ;; esac
				printf '%s=%s\n' "${key#env-}" "$value"
			done <<<"$keys"
		} >"$tmp"
	) || return 1
	mv "$tmp" "${STATE}/app.env"

	attr meridian-image >"${STATE}/image.tmp" \
		|| { log 'no meridian-image in metadata yet; run ./deploy/release.sh'; return 1; }
	mv "${STATE}/image.tmp" "${STATE}/image"

	# Which release this start is, for report_app to announce once it answers.
	attr meridian-release >"${STATE}/release" 2>/dev/null || : >"${STATE}/release"
}

prepare_app() {
	write_env

	local image registry
	image="$(cat "${STATE}/image")"
	registry="${image%%/*}"

	# The VM's service account pulls from Artifact Registry; no key file. COS
	# ships docker-credential-gcr for exactly this.
	if command -v docker-credential-gcr >/dev/null 2>&1; then
		docker-credential-gcr configure-docker --registries="$registry" >/dev/null
	fi

	docker network inspect "$NETWORK" >/dev/null 2>&1 || docker network create "$NETWORK" >/dev/null

	docker pull -q "$image" >/dev/null
	docker rm -f meridian >/dev/null 2>&1 || true

	# Old releases, so the 20 GB disk never fills. Only this app's images, and
	# the two most recent besides the one about to run are kept, which makes
	# rolling back to either of them a restart rather than a download.
	docker images --format '{{.Repository}}:{{.Tag}}' --filter "reference=${image%:*}" \
		| grep -vxF "$image" | tail -n +3 \
		| xargs -r docker rmi >/dev/null 2>&1 || true
	docker image prune -f >/dev/null 2>&1 || true
	log "starting ${image}"
}

run_app() {
	exec docker run --rm --name meridian \
		--network "$NETWORK" \
		--memory=512m \
		--env-file "${STATE}/app.env" \
		--log-opt max-size=10m --log-opt max-file=3 \
		"$(cat "${STATE}/image")"
}

# Waits for the app to answer on its own port, straight to the container rather
# than through Caddy, so neither DNS nor the certificate has to be in place, then
# writes the release id to the guest attribute release.sh is waiting on. Always
# succeeds: a failed ExecStartPost would stop the unit it is reporting on.
report_app() {
	local release ip
	release="$(cat "${STATE}/release" 2>/dev/null || true)"
	[ -n "$release" ] || return 0

	local _
	for _ in $(seq 1 120); do
		ip="$(docker inspect meridian \
			-f "{{with index .NetworkSettings.Networks \"${NETWORK}\"}}{{.IPAddress}}{{end}}" 2>/dev/null || true)"
		if [ -n "$ip" ] && curl -sf -o /dev/null --max-time 5 "http://${ip}:${APP_PORT}/"; then
			md instance/guest-attributes/meridian/release -X PUT --data "$release" >/dev/null \
				|| log 'could not report the release; is enable-guest-attributes set?'
			log "serving ${release}"
			return 0
		fi
		sleep 1
	done
	log "${release} did not answer within two minutes"
}

# ---- Caddy -------------------------------------------------------------------
#
# Caddy terminates HTTPS and gets its certificate from Let's Encrypt on its own,
# which needs `meridian-domain` pointing at this machine in DNS. With no domain
# yet it serves plain HTTP on :80, which is enough to check a fresh VM before
# DNS exists — and not enough for production, where the session cookie is
# `__Host-` and therefore HTTPS-only.

prepare_caddy() {
	local domain site
	domain="$(attr meridian-domain || true)"
	site="${domain:-:80}"

	mkdir -p "${STATE}/caddy/data" "${STATE}/caddy/config"
	printf '%s {\n\tencode zstd gzip\n\treverse_proxy meridian:%s\n}\n' \
		"$site" "$APP_PORT" >"${STATE}/caddy/Caddyfile"

	# COS drops inbound traffic except SSH at the host firewall. The VPC
	# firewall rule from provision.sh lets 80 and 443 reach the VM; these let
	# them reach Docker. Idempotent: -C checks before -A appends.
	# UDP 443 is HTTP/3.
	if command -v iptables >/dev/null 2>&1; then
		local rule proto port
		for rule in tcp:80 tcp:443 udp:443; do
			proto="${rule%:*}" port="${rule#*:}"
			iptables -w -C INPUT -p "$proto" --dport "$port" -j ACCEPT 2>/dev/null \
				|| iptables -w -A INPUT -p "$proto" --dport "$port" -j ACCEPT
		done
	fi

	docker network inspect "$NETWORK" >/dev/null 2>&1 || docker network create "$NETWORK" >/dev/null
	docker rm -f caddy >/dev/null 2>&1 || true
	log "serving ${site}"
}

run_caddy() {
	exec docker run --rm --name caddy \
		--network "$NETWORK" \
		--memory=128m \
		-p 80:80 -p 443:443 -p 443:443/udp \
		-v "${STATE}/caddy/Caddyfile:/etc/caddy/Caddyfile:ro" \
		-v "${STATE}/caddy/data:/data" \
		-v "${STATE}/caddy/config:/config" \
		--log-opt max-size=10m --log-opt max-file=3 \
		"$CADDY_IMAGE"
}

# ---- Watching for a release --------------------------------------------------

# A fingerprint of everything the app starts from: the image, the release id,
# the domain (it becomes SITE_URL) and every `env-*` key. Other metadata — SSH
# keys that `gcloud compute ssh` adds, the cloud-init document — is left out,
# so touching it does not restart the app.
app_state() {
	local key
	{
		printf 'image=%s\n' "$(attr meridian-image || true)"
		printf 'release=%s\n' "$(attr meridian-release || true)"
		printf 'domain=%s\n' "$(attr meridian-domain || true)"
		while IFS= read -r key; do
			case "$key" in env-*) printf '%s=%s\n' "$key" "$(attr "$key" || true)" ;; esac
		done < <(attr_keys | sort)
	} | sha256sum | cut -d' ' -f1
}

domain_state() { attr meridian-domain || true; }

# The ETag of the attribute directory, which changes whenever any key does.
etag_of() {
	md "instance/attributes/?recursive=true$1" -D - -o /dev/null \
		| tr -d '\r' | awk 'tolower($1) == "etag:" { print $2 }'
}

watch() {
	local etag last_app last_domain now_app now_domain
	etag="$(etag_of '')"
	last_app="$(app_state)"
	last_domain="$(domain_state)"
	log 'watching metadata for releases'

	while true; do
		# Held open until something changes, or for ten minutes. Comparing
		# fingerprints after every return — including a timeout — means a
		# change that slipped in between two requests is still picked up.
		etag="$(etag_of "&wait_for_change=true&timeout_sec=600&last_etag=${etag:-NONE}")" \
			|| { sleep 5; continue; }

		now_app="$(app_state)"
		if [ "$now_app" != "$last_app" ]; then
			log 'release, domain or environment changed; restarting the app'
			# A start that fails — no image before the first release, or a bad
			# one — must not end this loop: systemd retries the app on its
			# own, and exiting here would skip the Caddy restart below. The
			# watcher's replacement would then record the new domain as
			# already seen, and Caddy would keep the old one until a reboot.
			"$SYSTEMCTL" restart meridian.service \
				|| log 'the app did not start; systemd keeps retrying it'
			last_app="$now_app"
		fi

		now_domain="$(domain_state)"
		if [ "$now_domain" != "$last_domain" ]; then
			log 'domain changed; restarting Caddy'
			"$SYSTEMCTL" restart caddy.service
			last_domain="$now_domain"
		fi
	done
}

case "${1:-}" in
	prepare-app) prepare_app ;;
	run-app) run_app ;;
	report-app) report_app || true ;;
	prepare-caddy) prepare_caddy ;;
	run-caddy) run_caddy ;;
	watch) watch ;;
	write-env) write_env ;;
	*)
		echo "usage: $0 prepare-app|run-app|report-app|prepare-caddy|run-caddy|watch" >&2
		exit 2
		;;
esac
