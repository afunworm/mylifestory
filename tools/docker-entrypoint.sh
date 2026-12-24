#!/bin/sh
# Runs My Life Story as PUID:PGID (default 1000:1000, the image's "node" user). A host folder mounted at /data is handed to that user first,
# so bind mounts work without fiddling with permissions.
set -e
PUID="${PUID:-1000}"
PGID="${PGID:-1000}"
if [ "$(id -u)" = "0" ]; then
  mkdir -p "$DATA_DIR"
  if [ "$(stat -c %u "$DATA_DIR")" != "$PUID" ] || [ "$(stat -c %g "$DATA_DIR")" != "$PGID" ]; then
    echo "[My Life Story] giving $DATA_DIR to $PUID:$PGID"
    chown -R "$PUID:$PGID" "$DATA_DIR"
  fi
  exec su-exec "$PUID:$PGID" "$@"
fi
exec "$@"
