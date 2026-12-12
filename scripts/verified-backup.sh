#!/usr/bin/env bash
set -euo pipefail
umask 077
: "${PGSERVICEFILE:?Missing PostgreSQL service file}"
test -r "$PGSERVICEFILE"
export PGSERVICE=verein_backup
unset PGDATABASE
: "${BACKUP_DIRECTORY:?Use an encrypted external backup volume}"
test -d "$BACKUP_DIRECTORY"
command -v pg_dump >/dev/null
command -v docker >/dev/null
archive=$(mktemp "$BACKUP_DIRECTORY/verein-$(date -u +%Y%m%dT%H%M%SZ)-XXXXXX")
container=""
cleanup() {
  if [[ -n "$container" ]]; then docker container rm --force "$container" >/dev/null; fi
}
trap cleanup EXIT
pg_dump --no-owner --no-acl --format=custom --file="$archive"
container=$(docker run --network none --detach --rm -e POSTGRES_HOST_AUTH_METHOD=trust postgres:18)
for attempt in {1..45}; do
  if docker exec "$container" pg_isready -h 127.0.0.1 -U postgres >/dev/null; then break; fi
  sleep 1
done
docker exec -i "$container" pg_restore --exit-on-error --no-owner --no-acl -U postgres -d postgres < "$archive"
docker exec "$container" psql -U postgres -v ON_ERROR_STOP=1 -c 'SELECT id FROM "Booking" LIMIT 0' -c 'SELECT "sessionVersion" FROM "User" LIMIT 0'
mv "$archive" "$archive.verified.dump"
echo "Backup wiederhergestellt und geprüft."
