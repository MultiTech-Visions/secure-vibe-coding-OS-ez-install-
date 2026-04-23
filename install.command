#!/usr/bin/env bash
# macOS double-click target. Finder opens .command files in Terminal.app.
# This is a thin wrapper that invokes install.sh next to it.
DIR="$( cd "$( dirname "${BASH_SOURCE[0]}" )" && pwd )"
exec "$DIR/install.sh"
