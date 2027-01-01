FROM node:24-alpine AS base
# package.json の packageManager・CI・ローカル（mise.toml）と挙動を揃えるためバージョンを固定する
RUN corepack enable pnpm && corepack prepare pnpm@12.30.1 --activate

FROM base AS deps
WORKDIR /app
COPY pnpm-workspace.yaml package.json pnpm-lock.yaml ./
COPY packages/db/package.json ./packages/db/
COPY packages/credentials-db/package.json ./packages/credentials-db/
COPY packages/shared/package.json ./packages/shared/
COPY packages/queue/package.json ./packages/queue/
COPY packages/github-issues/package.json ./packages/github-issues/
COPY packages/onepassword/package.json ./packages/onepassword/
COPY jobs/scanner/package.json ./jobs/scanner/
RUN pnpm install --frozen-lockfile --filter @seiton/scanner...

FROM base AS runner
WORKDIR /app

# pnpm 仮想ストア（.pnpm）と各パッケージのシンボリックリンクを含む node_modules 一式
COPY --from=deps /app/node_modules ./node_modules
COPY --from=deps /app/packages/db/node_modules ./packages/db/node_modules
COPY --from=deps /app/packages/credentials-db/node_modules ./packages/credentials-db/node_modules
COPY --from=deps /app/packages/queue/node_modules ./packages/queue/node_modules
COPY --from=deps /app/packages/github-issues/node_modules ./packages/github-issues/node_modules
COPY --from=deps /app/packages/onepassword/node_modules ./packages/onepassword/node_modules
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
COPY packages/github-issues/src ./packages/github-issues/src
COPY packages/onepassword/src ./packages/onepassword/src
COPY packages/github-issues/package.json packages/github-issues/tsconfig.json ./packages/github-issues/
COPY packages/onepassword/package.json packages/onepassword/tsconfig.json ./packages/onepassword/
COPY jobs/scanner/src ./jobs/scanner/src
COPY jobs/scanner/package.json jobs/scanner/tsconfig.json ./jobs/scanner/

ENV NODE_ENV=production
WORKDIR /app/jobs/scanner
# 常駐 worker として起動する（Cloud Run Service）。単発 CLI 実行は
# コマンド上書きで src/index.ts + INTEGRATION_ID / ORGANIZATION_ID 指定
CMD ["node", "--import", "tsx/esm", "src/worker.ts"]
