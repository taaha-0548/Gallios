# One image for every provider on the hosted stack. docker compose builds one image per domain app and picks it with a
# build argument; here the eight apps are all built and the one to run is chosen at start by PROVIDER_APP, so a service
# cannot end up with the wrong app because a build argument was not passed. Build context is the repository root.
FROM node:20-alpine AS builder
WORKDIR /app
RUN corepack enable && corepack prepare pnpm@9.15.0 --activate
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json nest-cli.json ./
COPY libs ./libs
COPY packages ./packages
COPY apps/bank-service ./apps/bank-service
COPY apps/bureau-service ./apps/bureau-service
COPY apps/wallet-service ./apps/wallet-service
COPY apps/utility-service ./apps/utility-service
COPY apps/fbr-service ./apps/fbr-service
COPY apps/telco-service ./apps/telco-service
COPY apps/investment-service ./apps/investment-service
COPY apps/ecommerce-service ./apps/ecommerce-service
RUN pnpm install --frozen-lockfile
RUN pnpm --filter @gallio/provider-common build
RUN for app in bank-service bureau-service wallet-service utility-service fbr-service telco-service investment-service ecommerce-service; do \
      pnpm --filter @gallio/$app build && pnpm --filter @gallio/$app deploy --prod /out/$app || exit 1; \
    done

FROM node:20-alpine
WORKDIR /srv
ENV NODE_ENV=production
COPY --from=builder /out /srv
# PROVIDER_APP: bank-service | bureau-service | wallet-service | utility-service | fbr-service | telco-service | investment-service | ecommerce-service
CMD ["sh", "-c", "cd /srv/${PROVIDER_APP:?PROVIDER_APP is not set} && exec node dist/main.js"]
