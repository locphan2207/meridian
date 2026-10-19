# syntax=docker/dockerfile:1
#
# Meridian's server image. Runs on the VM that deploy/provision.sh creates.
#
# Three stages, and the split is not tidiness — it is the only way to satisfy
# two facts that pull in opposite directions. `adapter-node` externalises
# anything listed in `dependencies` rather than bundling it, so the runtime
# needs real `node_modules`. But it needs the *production* set: shipping the
# devDependencies would triple the image for a `svelte-check` that has already
# run. So one stage builds with everything, a second resolves production deps
# alone, and the runtime takes `build/` from the first and `node_modules` from
# the second.
#
# Checks and tests deliberately do not run here — see `cloudbuild.yaml`. A
# local `docker build` should build, and a red test should not look like a
# broken container.

# ---- build ------------------------------------------------------------------
FROM node:22-slim AS build
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY . .

# No build arguments: nothing is inlined into the client bundle at build time,
# so one image serves every configuration.
RUN npm run build

# ---- production dependencies ------------------------------------------------
FROM node:22-slim AS deps
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --omit=dev

# ---- runtime ----------------------------------------------------------------
FROM node:22-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production

COPY --from=deps  /app/node_modules ./node_modules
COPY --from=build /app/build        ./build
COPY package.json ./

# `adapter-node` binds 0.0.0.0 and reads PORT, 3000 when unset. On the VM it
# listens there inside a private Docker network and only Caddy can reach it.
# Nothing in the application needed changing to run this way.
EXPOSE 3000
USER node
CMD ["node", "build"]
