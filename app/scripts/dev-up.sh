#!/usr/bin/env bash
# One-command local dev environment (T112).
#   cd app && npm run dev        # or ./scripts/dev-up.sh
# Starts Docker, the local Supabase stack, `functions serve`, the newest
# iPhone simulator, Metro and the Glovebox dev build. Stop with ./scripts/dev-down.sh.
# Override the simulator with GLOVEBOX_SIM="iPhone 17".
set -euo pipefail

APP_DIR="$(cd "$(dirname "$0")/.." && pwd)"
ROOT_DIR="$(cd "$APP_DIR/.." && pwd)"
BUNDLE_ID="app.glovebox.ios"
FUNCTIONS_LOG=/tmp/glovebox-functions.log
FUNCTIONS_PID=/tmp/glovebox-functions.pid
METRO_LOG=/tmp/glovebox-metro.log
METRO_PID=/tmp/glovebox-metro.pid
METRO_PORT=8081

say()  { printf '\033[1;34m▶ %s\033[0m\n' "$*"; }
warn() { printf '\033[1;33m⚠ %s\033[0m\n' "$*"; }
die()  { printf '\033[1;31m✗ %s\033[0m\n' "$*" >&2; exit 1; }

# 1. Disk space ---------------------------------------------------------------
say "Disk space"
df -h ~ | tail -1
avail_gb=$(df -g ~ | awk 'NR==2 {print $4}')
if (( avail_gb < 15 )); then
  warn "Only ${avail_gb} GB free (under 15 GB). Docker images and Xcode builds may fail."
fi

# 2. Docker -------------------------------------------------------------------
say "Docker"
if ! docker info >/dev/null 2>&1; then
  open -a Docker
  printf '  waiting for Docker Desktop'
  for _ in $(seq 1 90); do
    docker info >/dev/null 2>&1 && break
    printf '.'; sleep 2
  done
  echo
  docker info >/dev/null 2>&1 || die "Docker did not start within 3 minutes."
fi
echo "  Docker is running"

# 3. Supabase + Edge Functions ------------------------------------------------
cd "$ROOT_DIR"
say "Supabase"
supabase start >/dev/null 2>&1 || supabase start   # idempotent; rerun to show the error
echo "  local stack is up"

say "Edge Functions (logs: $FUNCTIONS_LOG)"
if [[ -f "$FUNCTIONS_PID" ]] && kill -0 "$(cat "$FUNCTIONS_PID")" 2>/dev/null; then
  # restart so a changed supabase/.env.local is picked up
  kill "$(cat "$FUNCTIONS_PID")" 2>/dev/null || true
  sleep 1
fi
ENV_FILE="$ROOT_DIR/supabase/.env.local"
if [[ -f "$ENV_FILE" ]]; then
  grep -q '^GEMINI_API_KEY=.\+' "$ENV_FILE" \
    || warn "supabase/.env.local has no GEMINI_API_KEY: receipt scans will show the manual form."
  nohup supabase functions serve --env-file "$ENV_FILE" >"$FUNCTIONS_LOG" 2>&1 </dev/null &
else
  warn "supabase/.env.local is missing: serving functions without secrets (no AI scans)."
  nohup supabase functions serve >"$FUNCTIONS_LOG" 2>&1 </dev/null &
fi
echo $! >"$FUNCTIONS_PID"
echo "  functions serve pid $(cat "$FUNCTIONS_PID")"

# 4. Simulator ------------------------------------------------------------------
say "Simulator"
SIM_NAME="${GLOVEBOX_SIM:-}"
if [[ -z "$SIM_NAME" ]]; then
  # Newest iOS runtime first; within it, the highest-numbered iPhone (shortest name on ties).
  SIM_NAME=$(xcrun simctl list devices available -j | /usr/bin/python3 -c '
import json, re, sys
d = json.load(sys.stdin)["devices"]
def ver(rt):
    m = re.search(r"iOS-(\d+)-(\d+)", rt)
    return (int(m.group(1)), int(m.group(2))) if m else (-1, -1)
phones = [(ver(rt), x["name"]) for rt in d if "iOS" in rt
          for x in d[rt] if x["name"].startswith("iPhone")]
if phones:
    newest = max(v for v, _ in phones)  # several runtimes can share one iOS version
    def key(n):
        m = re.search(r"iPhone (\d+)", n)
        return (int(m.group(1)) if m else 0, -len(n))
    print(max((n for v, n in phones if v == newest), key=key))
')
fi
[[ -n "$SIM_NAME" ]] || die "No available iPhone simulator. Install one in Xcode → Settings → Components."
echo "  $SIM_NAME"
# keep exactly one booted device so `simctl ... booted` is unambiguous
xcrun simctl list devices booted -j | /usr/bin/python3 -c '
import json, sys
for devs in json.load(sys.stdin)["devices"].values():
    for x in devs: print(x["udid"], x["name"], sep="\t")
' | while IFS=$'\t' read -r udid name; do
  [[ "$name" == "$SIM_NAME" ]] || xcrun simctl shutdown "$udid"
done
xcrun simctl boot "$SIM_NAME" 2>/dev/null || true   # already booted is fine
# Simulator.app; newer Xcode ships DeviceHub.app instead
open -b com.apple.iphonesimulator 2>/dev/null \
  || open -a "$(xcode-select -p)/../Applications/DeviceHub.app" 2>/dev/null \
  || warn "Couldn't open the Simulator window; the device is booted anyway."
xcrun simctl bootstatus "$SIM_NAME" -b >/dev/null

# 5. Metro + app ---------------------------------------------------------------
cd "$APP_DIR"
start_metro() {
  if lsof -ti tcp:$METRO_PORT >/dev/null 2>&1; then
    echo "  Metro already running on :$METRO_PORT"
    return
  fi
  say "Metro (logs: $METRO_LOG)"
  # not CI=1: that turns off file watching, so edits would never fast-refresh
  nohup npx expo start --dev-client --port $METRO_PORT >"$METRO_LOG" 2>&1 </dev/null &
  echo $! >"$METRO_PID"
  for _ in $(seq 1 60); do
    curl -fs "http://127.0.0.1:$METRO_PORT/status" 2>/dev/null | grep -q running && break
    sleep 1
  done
  echo "  Metro pid $(cat "$METRO_PID")"
}

if xcrun simctl get_app_container booted "$BUNDLE_ID" >/dev/null 2>&1; then
  say "Dev build is installed"
  start_metro
else
  say "Dev build not installed on $SIM_NAME: building (first time takes a while)"
  npx expo run:ios --device "$SIM_NAME" --no-bundler
  start_metro
fi
say "Launching $BUNDLE_ID"
xcrun simctl terminate booted "$BUNDLE_ID" >/dev/null 2>&1 || true
xcrun simctl launch booted "$BUNDLE_ID" >/dev/null

# 6. Summary -------------------------------------------------------------------
cat <<EOF

✅ Glovebox is running on $SIM_NAME
   Sign-in codes (Mailpit): http://127.0.0.1:54324
   Supabase Studio:         http://127.0.0.1:54323
   Metro log:               $METRO_LOG
   Functions log:           $FUNCTIONS_LOG
   Stop everything:         cd app && ./scripts/dev-down.sh
EOF
