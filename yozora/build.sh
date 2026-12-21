#!/usr/bin/env bash
# Compatibility entry point for existing checkouts.
set -eu
exec "$(dirname "$0")/../dev" "$@"
