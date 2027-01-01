FROM node:24-alpine AS base
# package.json の packageManager・CI・ローカル（mise.toml）と挙動を揃えるためバージョンを固定する
RUN corepack enable pnpm && corepack prepare pnpm@12.30.1 --activate

# --- Dependencies ---
FROM base AS deps
WORKDIR /app
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY packages/db/package.json ./packages/db/
COPY packages/shared/package.json ./packages/shared/
COPY packages/credentials-db/package.json ./packages/credentials-db/
COPY packages/queue/package.json ./packages/queue/
COPY packages/github-issues/package.json ./packages/github-issues/
COPY packages/onepassword/package.json ./packages/onepassword/
COPY apps/web/package.json ./apps/web/
# 一部の package.json しかコピーしていないため、--filter で対象を絞る。
# pnpm 12 は未指定だと lockfile 上の全 importer の package.json を要求して失敗する
RUN pnpm install --frozen-lockfile --filter @seiton/web...

# --- Chrome 拡張 ---
# 画面から配る zip を作る。web と同じコミットから作り、API と拡張のバージョンをそろえる
FROM base AS extension
WORKDIR /app
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY packages/shared/package.json ./packages/shared/
COPY apps/extension/package.json ./apps/extension/
RUN pnpm install --frozen-lockfile --filter @seiton/extension...
COPY tsconfig.base.json ./
COPY packages/shared/ ./packages/shared/
COPY apps/extension/ ./apps/extension/
RUN pnpm --filter @seiton/extension run package:web

# --- Builder ---
FROM base AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY --from=deps /app/packages/db/node_modules ./packages/db/node_modules
COPY --from=deps /app/packages/shared/node_modules ./packages/shared/node_modules
COPY --from=deps /app/packages/credentials-db/node_modules ./packages/credentials-db/node_modules
COPY --from=deps /app/packages/queue/node_modules ./packages/queue/node_modules
COPY --from=deps /app/packages/github-issues/node_modules ./packages/github-issues/node_modules
COPY --from=deps /app/packages/onepassword/node_modules ./packages/onepassword/node_modules
COPY --from=deps /app/apps/web/node_modules ./apps/web/node_modules
COPY tsconfig.base.json ./
COPY packages/ ./packages/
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
COPY --from=extension /app/apps/web/public/extension ./apps/web/public/extension

USER nextjs
EXPOSE 3000
ENV PORT=3000
ENV HOSTNAME=0.0.0.0
CMD ["node", "apps/web/server.js"]
