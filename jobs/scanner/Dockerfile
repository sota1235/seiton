FROM node:24-alpine AS base
# バージョン未指定だとcorepackが最新版（現時点でpnpm 11系）を取得し、
# 未承認のbuild scriptsがある場合にinstallが失敗する（10系では警告のみ）。
# 他のDockerfile・CIと挙動を揃えるためバージョンを固定する
RUN corepack enable pnpm && corepack prepare pnpm@10.34.5 --activate

FROM base AS deps
WORKDIR /app
COPY pnpm-workspace.yaml package.json pnpm-lock.yaml ./
COPY packages/db/package.json ./packages/db/
COPY packages/shared/package.json ./packages/shared/
COPY jobs/scanner/package.json ./jobs/scanner/
RUN pnpm install --frozen-lockfile --filter @seiton/scanner...

FROM base AS runner
WORKDIR /app

# pnpm 仮想ストア（.pnpm）と各パッケージのシンボリックリンクを含む node_modules 一式
COPY --from=deps /app/node_modules ./node_modules
COPY --from=deps /app/packages/db/node_modules ./packages/db/node_modules
COPY --from=deps /app/jobs/scanner/node_modules ./jobs/scanner/node_modules

# tsconfig: jobs/scanner/node_modules/@seiton/db → ../../../../packages/db を辿るため
# packages/db/tsconfig.json も必要
COPY tsconfig.base.json ./
COPY packages/db/src ./packages/db/src
COPY packages/db/package.json packages/db/tsconfig.json ./packages/db/
COPY jobs/scanner/src ./jobs/scanner/src
COPY jobs/scanner/package.json jobs/scanner/tsconfig.json ./jobs/scanner/

ENV NODE_ENV=production
WORKDIR /app/jobs/scanner
CMD ["node", "--import", "tsx/esm", "src/index.ts"]
