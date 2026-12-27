# 公開デモ

仕様は [spec-demo.md](../specs/spec-demo.md) を参照。

## イメージで動かす

`main` に push すると、`publish-images.yml` が `ghcr.io/sota1235/seiton/demo` を公開する。DB や環境変数の用意は要らない。

```bash
docker run --rm -p 3000:3000 ghcr.io/sota1235/seiton/demo:main
```

手元の変更で作るときは、先に web と migration をビルドする。

```bash
docker build -f apps/web/Dockerfile -t seiton-web .
docker build -f jobs/migration/Dockerfile -t seiton-migration .
docker build -f demo/Dockerfile \
  --build-arg WEB_IMAGE=seiton-web --build-arg MIGRATION_IMAGE=seiton-migration \
  -t seiton-demo .
docker run --rm -p 3000:3000 seiton-demo
```

## 開発サーバーと E2E

デモの組織だけがある DB が要るため、普段の DB とは分ける。

```bash
docker compose exec postgres createdb -U postgres seiton_demo
docker compose exec postgres createdb -U postgres seiton_demo_credentials

export DATABASE_URL=postgresql://postgres:postgres@localhost:5432/seiton_demo
export CREDENTIALS_DB_URL=postgresql://postgres:postgres@localhost:5432/seiton_demo_credentials
pnpm --filter @seiton/migration start   # マイグレーションとプリセット
pnpm db:seed:demo

pnpm test:e2e:demo                      # web サーバーは自動で起動する
DEMO_MODE=true pnpm --filter @seiton/web dev
```

起動済みのコンテナに対して E2E を実行するときは、`E2E_DEMO_BASE_URL=http://localhost:3000 pnpm test:e2e:demo` とする。

## デモデータを直す

`packages/db/src/seeds/demo/data.ts` を編集する。`seedDemo` は組織がすでにある DB では失敗するので、試すときは DB を作り直す。Task の種別を足したら、その種別が出るデータも足す（足さないと E2E が失敗する）。

## 公開する

Cloud Run に、staging とは別のサービスとして置く。インフラは `sota1235_terraform`、デプロイは `seiton-deployer` で管理する。**まだ用意していない。**

- できれば GCP のプロジェクトも分ける。少なくとも、権限を何も付けていない専用のサービスアカウントで動かす
- IAP を付けず、未認証の呼び出しを許可する
- 最小インスタンス数は 0。データの日付は起動時に決まるため、常に動かしておかない
- 最大インスタンス数を小さくし（例: 2）、アクセスが集中したときの費用を抑える
- メモリは 512MB、CPU は 1 から始める。ファイルへの書き込みもメモリを使う
- 環境変数とシークレットは渡さない。鍵を渡すと起動しない
