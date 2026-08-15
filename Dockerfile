# syntax=docker/dockerfile:1
#
# Meridian on Cloud Run.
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

# `VITE_`-prefixed variables are inlined into the client bundle *here*, at
# build time, and read from the environment nowhere else. Passing this as a
# Cloud Run environment variable does nothing at all — by then the bundle is
# already written. It is public to anyone who loads the page, which is why it
# is a build argument rather than a secret; see `.env.example`.
#
# Empty is the right default. Without a key the feed polls every 20s and the
# status chip reads DELAYED PX, which is accurate rather than degraded: Cboe's
# quotes are delayed at source regardless.
ARG VITE_FINNHUB_KEY=""
ENV VITE_FINNHUB_KEY=$VITE_FINNHUB_KEY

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

# `adapter-node` binds 0.0.0.0 and reads PORT, which Cloud Run injects as 8080.
# Nothing in the application needed changing to run here.
EXPOSE 8080
USER node
CMD ["node", "build"]
