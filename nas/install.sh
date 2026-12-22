#!/bin/sh
# Tally: complete installation on a Synology NAS.
# DSM > Control Panel > Task Scheduler > Create > Scheduled Task > User-defined script, user: root.
# Paste this full text and run it once. It makes the folders, installs Tally and starts it.

BASE=/volume1/docker/tally     # the data, the backups and install.log
PORT=8381                      # http://<nas-ip>:8381 on the home network
HTTPS_PORT=8444                # https://<nas>.<tailnet>.ts.net:8444 through Tailscale
START=''                       # optional start figures (JSON), only used for a new installation

IMAGE=ghcr.io/ianbauters/tally:latest
SOURCE=https://github.com/IanBauters/tally/archive/refs/heads/main.tar.gz
NAME=tally

fail() { echo "STOPPED: $1"; exit 1; }

install() {
  date
  DOCKER=/usr/local/bin/docker
  [ -x "$DOCKER" ] || DOCKER=$(command -v docker)
  [ -n "$DOCKER" ] || fail "Docker not found. Install Container Manager."

  # The old version keeps running until the new one is ready.
  UPDATES=true
  if ! "$DOCKER" pull "$IMAGE"; then
    echo "The ready-made image is not available. Building Tally from the source on GitHub."
    rm -rf "$BASE/source"; mkdir "$BASE/source"
    curl -fsSL "$SOURCE" -o "$BASE/source/tally.tar.gz" || fail "The download failed. Check the internet connection of the NAS."
    tar -xzf "$BASE/source/tally.tar.gz" -C "$BASE/source" || fail "The download is damaged. Run this task again."
    IMAGE=tally:local; UPDATES=false
    "$DOCKER" build --pull -t "$IMAGE" "$BASE/source/tally-main" || fail "The build failed. Check the internet connection of the NAS."
    rm -rf "$BASE/source"
  fi

  # Version 1.0.0 had the name Kasboek. Copy its data once; the old folder stays as it is.
  OLD=/volume1/docker/kasboek
  "$DOCKER" stop kasboek >/dev/null 2>&1 && "$DOCKER" rm kasboek >/dev/null 2>&1 && echo "Removed the old Kasboek container."
  if [ ! -f "$BASE/data/tally.db" ] && [ -f "$OLD/data/kasboek.db" ]; then
    for x in "" -wal -shm; do
      [ ! -f "$OLD/data/kasboek.db$x" ] || cp -p "$OLD/data/kasboek.db$x" "$BASE/data/tally.db$x" || { rm -f "$BASE"/data/tally.db*; fail "Could not copy the Kasboek data."; }
    done
    echo "Copied the data from Kasboek."
  fi
  if [ -n "$START" ] && [ ! -f "$BASE/data/tally.db" ]; then printf '%s\n' "$START" >"$BASE/data/start.json"; echo "Added the start figures."; fi
  chown -R 1000:1000 "$BASE/data"   # the app runs as user 1000, not as root

  "$DOCKER" stop "$NAME" >/dev/null 2>&1
  "$DOCKER" rm "$NAME" >/dev/null 2>&1
  "$DOCKER" run -d --name "$NAME" --restart unless-stopped \
    -p "$PORT:8080" -v "$BASE/data:/data" -e TZ=Europe/Brussels \
    --label com.centurylinklabs.watchtower.enable=$UPDATES \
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
  [ $UPDATES = true ] || echo "NOTE: Watchtower cannot update this installation. Make the tally package on GitHub public, then run this task again."
  echo "READY"
}

mkdir -p "$BASE/data" || exit 1
install 2>&1 | tee "$BASE/install.log"
tail -n 1 "$BASE/install.log" | grep -q '^READY$'
