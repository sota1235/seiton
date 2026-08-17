FROM node:20-alpine AS base
RUN npm install -g pnpm

# --- Dependencies ---
FROM base AS deps
WORKDIR /app
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY packages/db/package.json ./packages/db/
COPY packages/shared/package.json ./packages/shared/
COPY packages/credentials-db/package.json ./packages/credentials-db/
COPY jobs/scanner/package.json ./jobs/scanner/
COPY apps/web/package.json ./apps/web/
RUN pnpm install --frozen-lockfile

# --- Builder ---
FROM base AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY --from=deps /app/packages/db/node_modules ./packages/db/node_modules
COPY --from=deps /app/packages/shared/node_modules ./packages/shared/node_modules
COPY --from=deps /app/packages/credentials-db/node_modules ./packages/credentials-db/node_modules
COPY --from=deps /app/jobs/scanner/node_modules ./jobs/scanner/node_modules
COPY --from=deps /app/apps/web/node_modules ./apps/web/node_modules
COPY tsconfig.base.json ./
COPY packages/ ./packages/
COPY jobs/scanner/ ./jobs/scanner/
COPY apps/web/ ./apps/web/
# next build のページデータ収集時に @seiton/db がモジュール読み込み時点で DATABASE_URL を要求するため、
# ビルド専用のダミー値を設定する（実際のDB接続は行われない。実行時の値はCloud Runの環境変数で上書きされる）
ENV DATABASE_URL="postgresql://build:build@localhost:5432/build"
RUN pnpm --filter @seiton/web build

# --- Runner ---
FROM base AS runner
WORKDIR /app
ENV NODE_ENV=production

# デプロイされているバージョン（Settings 画面に表示する）。
# イメージ自身が値を持つため、Cloud Run の環境変数設定とズレることがない。
# 未指定（ローカルビルド）の場合は空になり、画面では「ローカル開発環境」と表示される
ARG GIT_COMMIT_SHA=""
ARG GIT_BRANCH=""
ARG GIT_REPOSITORY=""
ARG BUILD_TIME=""
ENV GIT_COMMIT_SHA=$GIT_COMMIT_SHA
ENV GIT_BRANCH=$GIT_BRANCH
ENV GIT_REPOSITORY=$GIT_REPOSITORY
ENV BUILD_TIME=$BUILD_TIME

RUN addgroup --system --gid 1001 nodejs && \
    adduser --system --uid 1001 nextjs

COPY --from=builder /app/apps/web/.next/standalone ./
COPY --from=builder /app/apps/web/.next/static ./apps/web/.next/static
COPY --from=builder /app/apps/web/public ./apps/web/public

USER nextjs
EXPOSE 3000
ENV PORT=3000
ENV HOSTNAME=0.0.0.0
CMD ["node", "apps/web/server.js"]
