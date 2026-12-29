#!/bin/sh
# デモデータを今日の日付で作ってから、読み取り専用のユーザーで web を起動する
set -eu

# 同じコンテナを再起動しても、前回のデータを残さず最初の状態から作り直す
rm -rf "$PGDATA"
cp -a "$DEMO_PGDATA_TEMPLATE" "$PGDATA"

pg_ctl start --wait --silent --log=/tmp/postgres.log

(
  cd /srv/migration/jobs/migration
  INSTANCE_UNIX_SOCKET=/var/run/postgresql \
    DATABASE_URL=postgresql://postgres@localhost/seiton_dev \
    CREDENTIALS_DB_URL=postgresql://postgres@localhost/seiton_credentials \
    node --import tsx/esm src/seed-demo.ts
)

export DATABASE_URL=postgresql://demo_reader@127.0.0.1/seiton_dev
export CREDENTIALS_DB_URL=postgresql://demo_reader@127.0.0.1/seiton_credentials
exec node /srv/web/apps/web/server.js
