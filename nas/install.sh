#!/bin/sh
# Tally: install or reinstall on a Synology NAS.
# DSM > Control Panel > Task Scheduler > Create > Scheduled Task > User-defined script, user: root.
# Run it once. After that, Watchtower installs new versions. The result is in install.log in the folder below.

BASE=/volume1/docker/tally     # the data and the backups
PORT=8381                      # http://<nas-ip>:8381 on the home network
HTTPS_PORT=8444                # https://<nas>.<tailnet>.ts.net:8444 through Tailscale
IMAGE=ghcr.io/ianbauters/tally:latest
NAME=tally

mkdir -p "$BASE/data" || exit 1
exec >"$BASE/install.log" 2>&1
date
fail() { echo "STOPPED: $1"; exit 1; }

DOCKER=/usr/local/bin/docker
[ -x "$DOCKER" ] || DOCKER=$(command -v docker)
[ -n "$DOCKER" ] || fail "Docker not found. Install Container Manager."

# The old version keeps running until the new one is downloaded.
"$DOCKER" pull "$IMAGE" || fail "The download failed. Check the internet connection, and check that the GitHub package is public."

# Version 1.0.0 had the name Kasboek. Copy its data once; the old folder stays as it is.
OLD=/volume1/docker/kasboek
"$DOCKER" stop kasboek >/dev/null 2>&1 && "$DOCKER" rm kasboek >/dev/null 2>&1 && echo "Removed the old Kasboek container."
if [ ! -f "$BASE/data/tally.db" ] && [ -f "$OLD/data/kasboek.db" ]; then
  for x in "" -wal -shm; do
    [ ! -f "$OLD/data/kasboek.db$x" ] || cp -p "$OLD/data/kasboek.db$x" "$BASE/data/tally.db$x" || { rm -f "$BASE"/data/tally.db*; fail "Could not copy the Kasboek data."; }
  done
  echo "Copied the data from Kasboek."
fi

# Optional start figures for a new installation: from start.json, or from the package of version 1.0.1.
if [ ! -f "$BASE/data/tally.db" ] && [ ! -f "$BASE/data/start.json" ]; then
  PKG=$(ls "$BASE"/tally-1.0.1.tar.gz "$BASE"/tally-1.0.1.tar 2>/dev/null | head -n 1)
  if [ -f "$BASE/start.json" ]; then cp "$BASE/start.json" "$BASE/data/"
  elif [ -n "$PKG" ]; then tar -xOf "$PKG" tally/nas/start.json >"$BASE/data/start.json" || rm -f "$BASE/data/start.json"; fi
  [ ! -f "$BASE/data/start.json" ] || echo "Found start figures."
fi
chown -R 1000:1000 "$BASE/data"   # the app runs as user 1000, not as root

"$DOCKER" stop "$NAME" >/dev/null 2>&1
"$DOCKER" rm "$NAME" >/dev/null 2>&1
"$DOCKER" run -d --name "$NAME" --restart unless-stopped \
  -p "$PORT:8080" -v "$BASE/data:/data" -e TZ=Europe/Brussels \
  --label com.centurylinklabs.watchtower.enable=true \
  "$IMAGE" || fail "The container did not start. Is port $PORT in use?"

n=0
until "$DOCKER" exec "$NAME" node src/health.js; do
  n=$((n + 1)); [ $n -lt 20 ] || { "$DOCKER" logs "$NAME"; fail "Tally does not answer."; }
  sleep 1
done
echo "Tally runs on port $PORT."

TS=/var/packages/Tailscale/target/bin/tailscale
[ -x "$TS" ] || TS=$(command -v tailscale)
if [ -n "$TS" ]; then
  if "$TS" serve --bg --https="$HTTPS_PORT" "http://127.0.0.1:$PORT"; then echo "Tailscale addresses:"; "$TS" serve status
  else echo "Tailscale HTTPS is not on. Switch on HTTPS Certificates in the Tailscale admin console (DNS), then run this task again."; fi
else echo "Tailscale not found. Tally works on the home network only."; fi
echo "READY"
