# syntax=docker/dockerfile:1
FROM node:20-alpine AS builder
ARG APP_NAME=bank-service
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
RUN --mount=type=cache,id=gallio-pnpm-store,target=/root/.local/share/pnpm/store \
    pnpm install --frozen-lockfile
RUN pnpm --filter @gallio/provider-common build \
  && pnpm --filter @gallio/${APP_NAME} build \
  && pnpm --filter @gallio/${APP_NAME} deploy --prod /out

FROM node:20-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
COPY --from=builder /out /app
EXPOSE 3000
CMD ["node", "dist/main.js"]
