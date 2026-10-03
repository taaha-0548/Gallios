# The providers' Postgres for the hosted stack: the same image and init script as docker compose (28 databases, one per
# provider), run as a private service with a persistent disk. Build context is the repository root.
FROM postgres:16-alpine
COPY infra/docker/postgres/init-databases.sh /docker-entrypoint-initdb.d/01-init-databases.sh
# A Windows checkout can turn the script's line endings into CRLF, which makes /bin/sh fail on it: normalise them.
RUN sed -i 's/$//' /docker-entrypoint-initdb.d/01-init-databases.sh && chmod +x /docker-entrypoint-initdb.d/01-init-databases.sh
# A mounted disk has a lost+found directory at its root, which initdb refuses to use: keep the data one level down.
ENV PGDATA=/var/lib/postgresql/data/pgdata
EXPOSE 5432
