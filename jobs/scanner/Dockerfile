FROM node:24-alpine AS base
RUN corepack enable pnpm

FROM base AS deps
WORKDIR /app
COPY pnpm-workspace.yaml package.json pnpm-lock.yaml ./
COPY packages/db/package.json ./packages/db/
COPY packages/shared/package.json ./packages/shared/
COPY jobs/scanner/package.json ./jobs/scanner/
RUN pnpm install --frozen-lockfile --filter @seiton/scanner...

FROM base AS runner
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY --from=deps /app/packages/db/node_modules ./packages/db/node_modules
COPY --from=deps /app/jobs/scanner/node_modules ./jobs/scanner/node_modules
COPY packages/db/src ./packages/db/src
COPY packages/db/package.json ./packages/db/
COPY packages/shared/src ./packages/shared/src
COPY packages/shared/package.json ./packages/shared/
COPY jobs/scanner/src ./jobs/scanner/src
COPY jobs/scanner/package.json ./jobs/scanner/
COPY tsconfig.base.json ./

ENV NODE_ENV=production
WORKDIR /app/jobs/scanner
CMD ["node", "--import", "tsx/esm", "src/index.ts"]
