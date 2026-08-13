FROM node:24-alpine AS base
# バージョン未指定だとcorepackが最新版（現時点でpnpm 11系）を取得し、
# 未承認のbuild scriptsがある場合にinstallが失敗する（10系では警告のみ）。
# 他のDockerfile・CIと挙動を揃えるためバージョンを固定する
RUN corepack enable pnpm && corepack prepare pnpm@10.34.5 --activate

FROM base AS deps
WORKDIR /app
COPY pnpm-workspace.yaml package.json pnpm-lock.yaml ./
COPY packages/shared/package.json ./packages/shared/
COPY apps/slack-app/package.json ./apps/slack-app/
RUN pnpm install --frozen-lockfile --filter @seiton/slack-app...

FROM base AS runner
WORKDIR /app

# pnpm 仮想ストア（.pnpm）と各パッケージのシンボリックリンクを含む node_modules 一式
COPY --from=deps /app/node_modules ./node_modules
COPY --from=deps /app/apps/slack-app/node_modules ./apps/slack-app/node_modules

# tsconfig: apps/slack-app/node_modules/@seiton/shared のシンボリックリンクを辿るため各 tsconfig.json も必要
COPY tsconfig.base.json ./
COPY packages/shared/src ./packages/shared/src
COPY packages/shared/package.json packages/shared/tsconfig.json ./packages/shared/
COPY apps/slack-app/src ./apps/slack-app/src
COPY apps/slack-app/package.json apps/slack-app/tsconfig.json ./apps/slack-app/

ENV NODE_ENV=production
ENV PORT=3001
EXPOSE 3001
WORKDIR /app/apps/slack-app
CMD ["node", "--import", "tsx/esm", "src/index.ts"]
