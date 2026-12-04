FROM postgis/postgis:17-3.5

# Scripts in /docker-entrypoint-initdb.d run in name order on a fresh volume only.
COPY ./init.sql /docker-entrypoint-initdb.d/01-init.sql
COPY ./procedures.sql /docker-entrypoint-initdb.d/02-procedures.sql

HEALTHCHECK --interval=10s --timeout=5s --start-period=10s --retries=5 \
  CMD pg_isready -U ${POSTGRES_USER:-postgres} -d ${POSTGRES_DB:-postgres} || exit 1
