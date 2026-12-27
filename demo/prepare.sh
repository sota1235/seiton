#!/bin/sh
# イメージのビルド時に、マイグレーションとプリセットのシードまで済ませた DB を作る
set -eu

initdb --username=postgres --encoding=UTF8 --locale=C --auth=trust >/dev/null
cp /srv/demo/pg_hba.conf "$PGDATA/pg_hba.conf"
# 起動のたびに作り直すデータなので、ディスクへの書き込みを待たない
cat >> "$PGDATA/postgresql.conf" <<'CONF'
listen_addresses = '127.0.0.1'
max_connections = 40
shared_buffers = 32MB
fsync = off
synchronous_commit = off
full_page_writes = off
CONF

pg_ctl start --wait --silent --log=/tmp/postgres.log
createdb --username=postgres seiton_dev
createdb --username=postgres seiton_credentials

cd /srv/migration/jobs/migration
INSTANCE_UNIX_SOCKET=/var/run/postgresql \
  DATABASE_URL=postgresql://postgres@localhost/seiton_dev \
  CREDENTIALS_DB_URL=postgresql://postgres@localhost/seiton_credentials \
  node --import tsx/esm src/index.ts

psql --username=postgres --dbname=postgres --quiet --set=ON_ERROR_STOP=1 <<'SQL'
CREATE ROLE demo_reader LOGIN;
ALTER ROLE demo_reader SET default_transaction_read_only = on;
SQL
for database in seiton_dev seiton_credentials; do
  psql --username=postgres --dbname="$database" --quiet --set=ON_ERROR_STOP=1 \
    --command='GRANT SELECT ON ALL TABLES IN SCHEMA public TO demo_reader'
done

pg_ctl stop --wait --silent --mode=fast
