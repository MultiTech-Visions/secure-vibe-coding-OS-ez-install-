#!/usr/bin/env bash
# Double-click to launch Convex dev + Next.js dev in their own windows.
set -u
SCRIPT_DIR="$( cd "$( dirname "${BASH_SOURCE[0]}" )" && pwd )"
cd "$SCRIPT_DIR"

BOLD=$'\033[1m'; CYAN=$'\033[36m'; GREEN=$'\033[32m'; YELLOW=$'\033[33m'; RED=$'\033[31m'; RESET=$'\033[0m'

pause_and_exit() {
  echo
  if [ -t 0 ] && [ -t 1 ]; then
    read -r -p "Press Enter to close this window..." _ || true
  fi
  exit "${1:-0}"
}

printf "\n%s%sStarting dev servers...%s\n\n" "$BOLD" "$CYAN" "$RESET"

if [ ! -f ".env.local" ]; then
  printf "%s.env.local not found.%s Run install.sh / install.command first.\n" "$RED" "$RESET"
  pause_and_exit 1
fi

open_in_terminal() {
  local title="$1" cmd="$2"
  case "$(uname -s)" in
    Darwin)
      local esc="${cmd//\\/\\\\}"; esc="${esc//\"/\\\"}"
      osascript -e "tell application \"Terminal\" to do script \"cd \\\"$SCRIPT_DIR\\\" && $esc\"" >/dev/null
      return 0
      ;;
    Linux)
      for bin in gnome-terminal konsole xfce4-terminal xterm; do
        if command -v "$bin" >/dev/null 2>&1; then
          case "$bin" in
            gnome-terminal) "$bin" --title "$title" -- bash -lc "cd \"$SCRIPT_DIR\" && $cmd; exec bash" & ;;
            konsole)        "$bin" -p "tabtitle=$title" -e bash -lc "cd \"$SCRIPT_DIR\" && $cmd; exec bash" & ;;
            xfce4-terminal) "$bin" --title "$title" -e "bash -lc 'cd \"$SCRIPT_DIR\" && $cmd; exec bash'" & ;;
            xterm)          "$bin" -T "$title" -e bash -lc "cd \"$SCRIPT_DIR\" && $cmd; exec bash" & ;;
          esac
          disown || true
          return 0
        fi
      done
      return 1
      ;;
    *)
      return 1
      ;;
  esac
}

open_in_terminal "Convex Dev"  "npx convex dev"
CV=$?
open_in_terminal "Next.js Dev" "npm run dev"
NX=$?

if [ "$CV" -eq 0 ] && [ "$NX" -eq 0 ]; then
  printf "%s✓%s Both dev servers are starting in new terminal windows.\n" "$GREEN" "$RESET"
  printf "    %s•%s Next.js URL will appear in the 'Next.js Dev' window.\n" "$CYAN" "$RESET"
else
  printf "%s!%s Could not open new terminal windows automatically.\n" "$YELLOW" "$RESET"
  echo "Run these in two separate terminals:"
  printf "    %snpx convex dev%s\n" "$CYAN" "$RESET"
  printf "    %snpm run dev%s\n" "$CYAN" "$RESET"
fi

pause_and_exit 0
