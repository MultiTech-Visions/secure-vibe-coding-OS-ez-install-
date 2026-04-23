#!/usr/bin/env bash
# Secure Vibe Coding OS — double-click installer for macOS & Linux.
# On macOS, use install.command (same contents, Finder-friendly extension).
set -u

# Always operate from the directory this script lives in.
SCRIPT_DIR="$( cd "$( dirname "${BASH_SOURCE[0]}" )" && pwd )"
cd "$SCRIPT_DIR"

BOLD=$'\033[1m'; GREEN=$'\033[32m'; YELLOW=$'\033[33m'; RED=$'\033[31m'
CYAN=$'\033[36m'; RESET=$'\033[0m'

pause_and_exit() {
  echo
  # Only pause if launched by double-click (interactive TTY). CI / pipes skip it.
  if [ -t 0 ] && [ -t 1 ]; then
    read -r -p "Press Enter to close this window..." _ || true
  fi
  exit "${1:-0}"
}

printf "\n%s%s=====================================================%s\n" "$BOLD" "$CYAN" "$RESET"
printf "%s%s  Secure Vibe Coding OS — Installer%s\n" "$BOLD" "$CYAN" "$RESET"
printf "%s%s=====================================================%s\n\n" "$BOLD" "$CYAN" "$RESET"

if ! command -v node >/dev/null 2>&1; then
  printf "%s%sNode.js is not installed.%s\n" "$BOLD" "$RED" "$RESET"
  echo
  echo "Please install Node.js 18 or newer from:"
  printf "  %s%shttps://nodejs.org/%s\n" "$BOLD" "$CYAN" "$RESET"
  echo
  echo "Once installed, double-click this installer again."
  pause_and_exit 1
fi

NODE_MAJOR="$(node -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0)"
if [ "$NODE_MAJOR" -lt 18 ] 2>/dev/null; then
  printf "%s%sNode.js 18+ required. You have %s.%s\n" "$BOLD" "$RED" "$(node -v)" "$RESET"
  echo "Update from: https://nodejs.org/"
  pause_and_exit 1
fi

printf "%s✓%s Node $(node -v) detected\n" "$GREEN" "$RESET"
printf "%s•%s Launching installer...\n" "$CYAN" "$RESET"
echo

node scripts/install-wizard.mjs
EXIT_CODE=$?

if [ "$EXIT_CODE" -ne 0 ]; then
  printf "\n%s%sInstaller exited with an error (code %s).%s\n" "$BOLD" "$YELLOW" "$EXIT_CODE" "$RESET"
  echo "Scroll up for details. You can safely re-run this installer — every step is idempotent."
fi

pause_and_exit "$EXIT_CODE"
