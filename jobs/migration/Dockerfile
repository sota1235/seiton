FROM node:24-alpine AS base
# バージョン未指定だとcorepackが最新版（現時点でpnpm 11系）を取得し、
# 未承認のbuild scriptsがある場合にinstallが失敗する（10系では警告のみ）。
# 他のDockerfile・CIと挙動を揃えるためバージョンを固定する
RUN corepack enable pnpm && corepack prepare pnpm@10.34.5 --activate

FROM base AS deps
WORKDIR /app
COPY pnpm-workspace.yaml package.json pnpm-lock.yaml ./
COPY packages/db/package.json ./packages/db/
COPY packages/credentials-db/package.json ./packages/credentials-db/
COPY packages/shared/package.json ./packages/shared/
COPY jobs/migration/package.json ./jobs/migration/
RUN pnpm install --frozen-lockfile --filter @seiton/migration...

FROM base AS runner
WORKDIR /app

# pnpm 仮想ストア（.pnpm）と各パッケージのシンボリックリンクを含む node_modules 一式
COPY --from=deps /app/node_modules ./node_modules
COPY --from=deps /app/packages/db/node_modules ./packages/db/node_modules
COPY --from=deps /app/packages/credentials-db/node_modules ./packages/credentials-db/node_modules
COPY --from=deps /app/jobs/migration/node_modules ./jobs/migration/node_modules

# tsconfig: jobs/migration/node_modules/@seiton/db 等のシンボリックリンクを辿るため各 tsconfig.json も必要
# @seiton/db が実行時に @seiton/shared に依存しているため packages/shared も必要
COPY tsconfig.base.json ./
COPY packages/shared/src ./packages/shared/src
COPY packages/shared/package.json packages/shared/tsconfig.json ./packages/shared/
COPY packages/db/src ./packages/db/src
COPY packages/db/drizzle ./packages/db/drizzle
COPY packages/db/package.json packages/db/tsconfig.json ./packages/db/
COPY packages/credentials-db/src ./packages/credentials-db/src
COPY packages/credentials-db/drizzle ./packages/credentials-db/drizzle
COPY packages/credentials-db/package.json packages/credentials-db/tsconfig.json ./packages/credentials-db/
COPY jobs/migration/src ./jobs/migration/src
COPY jobs/migration/package.json jobs/migration/tsconfig.json ./jobs/migration/

ENV NODE_ENV=production
WORKDIR /app/jobs/migration
CMD ["node", "--import", "tsx/esm", "src/index.ts"]
