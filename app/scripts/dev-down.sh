#!/usr/bin/env bash
# Stops what dev-up.sh started (T112): Metro, `supabase functions serve`, the Supabase stack.
# Docker Desktop and the simulator are left running.
set -uo pipefail
ROOT_DIR="$(cd "$(dirname "$0")/../.." && pwd)"

stop_pidfile() {
  local name=$1 file=$2
  if [[ -f "$file" ]] && kill -0 "$(cat "$file")" 2>/dev/null; then
    pkill -P "$(cat "$file")" 2>/dev/null || true
    kill "$(cat "$file")" 2>/dev/null && echo "stopped $name"
  fi
  rm -f "$file"
}

stop_pidfile Metro /tmp/glovebox-metro.pid
# anything still holding the Metro port (e.g. started by `expo run:ios`)
pids=$(lsof -ti tcp:8081 2>/dev/null || true)
[[ -n "$pids" ]] && kill $pids 2>/dev/null && echo "stopped process on :8081"

stop_pidfile "functions serve" /tmp/glovebox-functions.pid
pkill -f "supabase functions serve" 2>/dev/null || true

cd "$ROOT_DIR" && supabase stop
