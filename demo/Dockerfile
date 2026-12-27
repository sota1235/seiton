# 公開デモのイメージ（docs/specs/spec-demo.md・docs/guides/demo.md）。
# 本番と同じ web / migration のイメージに、データ入りの PostgreSQL を足して 1 つにまとめる。
# デモ専用のコードをビルドし直さないため、画面は必ず同じバージョンの web と一致する
ARG WEB_IMAGE=ghcr.io/sota1235/seiton/web:main
ARG MIGRATION_IMAGE=ghcr.io/sota1235/seiton/migration:main

FROM ${WEB_IMAGE} AS web
FROM ${MIGRATION_IMAGE} AS migration

# 本番の Cloud SQL・CI とメジャーバージョンを合わせる
FROM postgres:16-alpine@sha256:38fc304aa5b136f221507ef048367b45c83eb46f171b72bb944de128966a79d6
RUN apk add --no-cache libstdc++
COPY --from=web /usr/local/bin/node /usr/local/bin/node
COPY --from=web /app /srv/web
COPY --from=migration /app /srv/migration
COPY demo/pg_hba.conf demo/prepare.sh demo/start.sh /srv/demo/

# ビルド時に作った DB（template）を、起動のたびに PGDATA へ複製して使う
ENV PGDATA=/srv/postgres/data DEMO_PGDATA_TEMPLATE=/srv/postgres/template
RUN install -d -o postgres -g postgres -m 700 /srv/postgres
USER postgres
# マイグレーションはビルド時に済ませる。デモデータは日付が動くため、起動のたびに作る
RUN PGDATA="$DEMO_PGDATA_TEMPLATE" sh /srv/demo/prepare.sh

ENV NODE_ENV=production DEMO_MODE=true PORT=3000 HOSTNAME=0.0.0.0
EXPOSE 3000
ENTRYPOINT ["sh", "/srv/demo/start.sh"]
CMD []
