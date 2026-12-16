#!/usr/bin/env bash
# On-demand test bb for this plugin: a fresh, throwaway bb on free ports with
# its own data dir, onboarding skipped, the plugin installed from the working
# tree and a demo thread with a multi-block decision reply.
# UI checks and screenshots run against it, never against your real bb.
#
#   scripts/sandbox.sh up         create it (or reuse the running one), install, seed
#   scripts/sandbox.sh install    rebuild and reinstall the plugin after a change
#   scripts/sandbox.sh url        print the demo thread's URL
#   scripts/sandbox.sh status     show where it runs
#   scripts/sandbox.sh bb ...     run any bb command against it
#   scripts/sandbox.sh down       stop it and delete its data
set -euo pipefail

PLUGIN_DIR="$(cd "$(dirname "$0")/.." && pwd)"
STATE="$PLUGIN_DIR/.sandbox/state.env"

find_app() {
  if [ -n "${BB_APP_JS:-}" ]; then echo "$BB_APP_JS"; return; fi
  local version app
  version="$(bb --version)"
  for app in "$HOME"/.bb/app-versions/"$version"/node_modules/bb-app/dist/bb-app.js \
    "$HOME"/.bb-machines/*/app-versions/"$version"/node_modules/bb-app/dist/bb-app.js; do
    [ -f "$app" ] && { echo "$app"; return; }
  done
  echo "bb-app.js for bb $version not found; set BB_APP_JS" >&2
  exit 1
}

free_port() {
  python3 -c 'import socket; s=socket.socket(); s.bind(("127.0.0.1", 0)); print(s.getsockname()[1])'
}

load() { [ -f "$STATE" ] && . "$STATE"; }
up_now() { [ -n "${URL:-}" ] && curl -fs -o /dev/null --max-time 2 "$URL/"; }

# Drop the calling thread's ids and data dir so commands never hit the real bb.
sbb() {
  env -u BB_THREAD_ID -u BB_PROJECT_ID -u BB_ENVIRONMENT_ID -u BB_THREAD_STORAGE \
    BB_DATA_DIR="$DIR" BB_SERVER_URL="$URL" BB_HOST_DAEMON_PORT="$DAEMON_PORT" bb "$@"
}

json_field() {
  python3 -c 'import json,sys; d=json.load(sys.stdin); print(d.get(sys.argv[1]) or d.get("thread", {}).get(sys.argv[1]) or "")' "$1"
}

server_host_id() {
  sbb host list --json | python3 -c 'import json,sys; print(next(h["id"] for h in json.load(sys.stdin) if h["status"] == "connected"))'
}

install_plugin() {
  (cd "$PLUGIN_DIR" && bb plugin build >/dev/null)
  sbb plugin install "$PLUGIN_DIR" --yes >/dev/null
  echo "installed $(cd "$PLUGIN_DIR" && node -p 'require("./package.json").version') from the working tree"
}

seed() {
  local root="$DIR/demo-project" host project thread
  mkdir -p "$root/mockups"
  cat >"$root/mockups/hero-split.svg" <<'SVG'
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 400" fill="none">
  <rect width="640" height="400" rx="14" fill="#F8FAFC"/>
  <rect x="24" y="20" width="592" height="36" rx="8" fill="#FFFFFF" stroke="#E2E8F0"/>
  <circle cx="44" cy="38" r="6" fill="#0F172A"/>
  <rect x="60" y="34" width="64" height="8" rx="4" fill="#CBD5E1"/>
  <rect x="524" y="30" width="76" height="16" rx="6" fill="#0F172A"/>
  <rect x="36" y="102" width="110" height="18" rx="9" fill="#DBEAFE"/>
  <rect x="36" y="136" width="236" height="22" rx="6" fill="#0F172A"/>
  <rect x="36" y="166" width="200" height="22" rx="6" fill="#0F172A"/>
  <rect x="36" y="204" width="248" height="10" rx="5" fill="#94A3B8"/>
  <rect x="36" y="222" width="210" height="10" rx="5" fill="#94A3B8"/>
  <rect x="36" y="256" width="108" height="34" rx="8" fill="#2563EB"/>
  <rect x="156" y="256" width="96" height="34" rx="8" fill="#FFFFFF" stroke="#CBD5E1"/>
  <rect x="316" y="88" width="288" height="264" rx="12" fill="#FFFFFF" stroke="#CBD5E1" stroke-width="1.5"/>
  <rect x="336" y="110" width="248" height="24" rx="6" fill="#F1F5F9"/>
  <rect x="336" y="148" width="116" height="84" rx="8" fill="#EFF6FF" stroke="#BFDBFE"/>
  <rect x="468" y="148" width="116" height="84" rx="8" fill="#F8FAFC" stroke="#E2E8F0"/>
  <rect x="336" y="248" width="248" height="84" rx="8" fill="#F8FAFC" stroke="#E2E8F0"/>
  <rect x="352" y="266" width="140" height="10" rx="5" fill="#64748B"/>
  <rect x="352" y="286" width="204" height="8" rx="4" fill="#CBD5E1"/>
  <rect x="352" y="302" width="176" height="8" rx="4" fill="#CBD5E1"/>
</svg>
SVG
  cat >"$root/mockups/hero-centered.svg" <<'SVG'
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 400" fill="none">
  <rect width="640" height="400" rx="14" fill="#F8FAFC"/>
  <rect x="24" y="20" width="592" height="36" rx="8" fill="#FFFFFF" stroke="#E2E8F0"/>
  <circle cx="44" cy="38" r="6" fill="#0F172A"/>
  <rect x="260" y="34" width="120" height="8" rx="4" fill="#CBD5E1"/>
  <rect x="524" y="30" width="76" height="16" rx="6" fill="#0F172A"/>
  <rect x="256" y="76" width="128" height="18" rx="9" fill="#DBEAFE"/>
  <rect x="136" y="106" width="368" height="24" rx="6" fill="#0F172A"/>
  <rect x="184" y="140" width="272" height="10" rx="5" fill="#94A3B8"/>
  <rect x="208" y="164" width="108" height="32" rx="8" fill="#2563EB"/>
  <rect x="328" y="164" width="104" height="32" rx="8" fill="#FFFFFF" stroke="#CBD5E1"/>
  <rect x="64" y="216" width="512" height="160" rx="12" fill="#FFFFFF" stroke="#CBD5E1" stroke-width="1.5"/>
  <rect x="84" y="236" width="472" height="22" rx="6" fill="#F1F5F9"/>
  <rect x="84" y="272" width="148" height="84" rx="8" fill="#EFF6FF" stroke="#BFDBFE"/>
  <rect x="246" y="272" width="148" height="84" rx="8" fill="#F8FAFC" stroke="#E2E8F0"/>
  <rect x="408" y="272" width="148" height="84" rx="8" fill="#F8FAFC" stroke="#E2E8F0"/>
</svg>
SVG
  host="$(server_host_id)"
  project="$(sbb project create --name "Product UI" --root "$root" --machine "$host" --json | json_field id)"
  {
    echo "Reply with verbatim copy of the exact Markdown between the BEGIN and END lines below (including the triple backtick code fences), nothing else, and do not use any tools."
    echo
    echo "BEGIN"
    cat "$PLUGIN_DIR/scripts/demo/reply.md"
    echo "END"
  } >"$DIR/demo-prompt.md"
  thread="$(sbb thread spawn --project "$project" --environment "$root" \
    --provider "${SANDBOX_PROVIDER:-claude-code}" --model "${SANDBOX_MODEL:-haiku}" \
    --title "Hero layout & migration" --prompt-file "$DIR/demo-prompt.md" --json | json_field id)"
  sbb thread wait "$thread" --timeout 180 >/dev/null
  sbb thread read "$thread" >/dev/null
  if ! sbb thread output "$thread" | grep -q "Hero layout"; then
    echo "the demo reply does not match scripts/demo/reply.md; see thread $thread" >&2
    exit 1
  fi
  {
    echo "PROJECT_ID=$project"
    echo "THREAD_ID=$thread"
    echo "THREAD_URL=$URL/projects/$project/threads/$thread"
  } >>"$STATE"
}

cmd_up() {
  load || true
  if up_now; then echo "sandbox already running at $URL"; return; fi
  rm -rf "$PLUGIN_DIR/.sandbox"
  mkdir -p "$PLUGIN_DIR/.sandbox"
  local tmp="${TMPDIR:-/tmp}"
  DIR="$(mktemp -d "${tmp%/}/bb-sandbox-decisions.XXXXXX")"
  PORT="$(free_port)"
  DAEMON_PORT="$(free_port)"
  URL="http://127.0.0.1:$PORT"
  local app
  app="$(find_app)"
  {
    echo "DIR=$DIR"
    echo "PORT=$PORT"
    echo "DAEMON_PORT=$DAEMON_PORT"
    echo "URL=$URL"
    echo "APP=$app"
  } >"$STATE"
  BB_SKIP_ONBOARDING=1 perl -MPOSIX -e 'POSIX::setsid(); exec @ARGV' \
    node "$app" --data-dir "$DIR" --server-port "$PORT" --host-daemon-port "$DAEMON_PORT" \
    --bundled --no-in-app-updates start </dev/null >"$DIR/server.log" 2>&1 &
  for _ in $(seq 1 60); do up_now && break; sleep 1; done
  up_now || { echo "sandbox did not start; see $DIR/server.log" >&2; exit 1; }
  for _ in $(seq 1 30); do sbb host list 2>/dev/null | grep -q connected && break; sleep 1; done
  echo "sandbox running at $URL (data: $DIR)"
  install_plugin
  seed
  load
  echo "demo thread: $THREAD_URL"
}

cmd_down() {
  load || { echo "no sandbox"; return; }
  node "$APP" --data-dir "$DIR" stop >/dev/null 2>&1 || true
  for _ in $(seq 1 15); do up_now || break; sleep 1; done
  up_now && { echo "sandbox still running at $URL" >&2; exit 1; }
  rm -rf "$DIR" "$PLUGIN_DIR/.sandbox"
  echo "sandbox stopped and deleted"
}

need_up() { load && up_now || { echo "no sandbox running; run scripts/sandbox.sh up" >&2; exit 1; }; }

case "${1:-}" in
  up) cmd_up ;;
  install) need_up; install_plugin ;;
  url) need_up; echo "$THREAD_URL" ;;
  status) if load && up_now; then cat "$STATE"; else echo "no sandbox running"; fi ;;
  bb) shift; need_up; sbb "$@" ;;
  down) cmd_down ;;
  *) sed -n '2,12p' "$0"; exit 2 ;;
esac
