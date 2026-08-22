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
COPY packages/queue/package.json ./packages/queue/
COPY jobs/scanner/package.json ./jobs/scanner/
RUN pnpm install --frozen-lockfile --filter @seiton/scanner...

FROM base AS runner
WORKDIR /app

# pnpm 仮想ストア（.pnpm）と各パッケージのシンボリックリンクを含む node_modules 一式
COPY --from=deps /app/node_modules ./node_modules
COPY --from=deps /app/packages/db/node_modules ./packages/db/node_modules
COPY --from=deps /app/packages/credentials-db/node_modules ./packages/credentials-db/node_modules
COPY --from=deps /app/packages/queue/node_modules ./packages/queue/node_modules
COPY --from=deps /app/jobs/scanner/node_modules ./jobs/scanner/node_modules

# tsconfig: jobs/scanner/node_modules/@seiton/db 等のシンボリックリンクを辿るため各 tsconfig.json も必要
# @seiton/db が実行時に @seiton/shared に依存しているため packages/shared も必要
COPY tsconfig.base.json ./
COPY packages/shared/src ./packages/shared/src
COPY packages/shared/package.json packages/shared/tsconfig.json ./packages/shared/
COPY packages/db/src ./packages/db/src
COPY packages/db/package.json packages/db/tsconfig.json ./packages/db/
COPY packages/credentials-db/src ./packages/credentials-db/src
COPY packages/credentials-db/package.json packages/credentials-db/tsconfig.json ./packages/credentials-db/
COPY packages/queue/src ./packages/queue/src
COPY packages/queue/package.json packages/queue/tsconfig.json ./packages/queue/
COPY jobs/scanner/src ./jobs/scanner/src
COPY jobs/scanner/package.json jobs/scanner/tsconfig.json ./jobs/scanner/

ENV NODE_ENV=production
WORKDIR /app/jobs/scanner
# 常駐 worker として起動する（Cloud Run Service）。単発 CLI 実行は
# コマンド上書きで src/index.ts + INTEGRATION_ID / ORGANIZATION_ID 指定
CMD ["node", "--import", "tsx/esm", "src/worker.ts"]
