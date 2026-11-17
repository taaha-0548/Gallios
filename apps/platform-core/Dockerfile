FROM node:20-alpine
RUN corepack enable pnpm
WORKDIR /app
COPY package.json pnpm-workspace.yaml tsconfig.base.json pnpm-lock.yaml* ./
COPY apps/platform-core ./apps/platform-core
COPY packages/connector-contracts ./packages/connector-contracts
COPY packages/use-case-config ./packages/use-case-config
COPY packages/http-logging ./packages/http-logging
COPY packages/otel-node ./packages/otel-node
COPY infra/docker/institution-registry.json ./infra/docker/institution-registry.json
RUN pnpm install --filter @gallio/platform-core...
RUN pnpm --filter @gallio/connector-contracts build \
  && pnpm --filter @gallio/use-case-config build \
  && pnpm --filter @gallio/http-logging build \
  && pnpm --filter @gallio/otel build \
  && pnpm --filter @gallio/platform-core build
WORKDIR /app/apps/platform-core
ENV INSTITUTION_REGISTRY_PATH=/app/infra/docker/institution-registry.json
ENV NODE_ENV=production
EXPOSE 3000
CMD ["node", "dist/main.js"]
