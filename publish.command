#!/bin/bash
#
# Outside — publish to the production server
#
# Double-click this file in Finder, or run ./publish.command from a terminal.
#
# Pushes main to GitHub, then connects to the server with a key that can do
# exactly one thing: pull main and run `./run-prod.command rebuild`. That
# command is fixed on the server, in ~/.ssh/authorized_keys:
#
#   command="export PATH=/opt/homebrew/bin:/usr/local/bin:$PATH; cd /path/to/Outside && git pull --ff-only && ./run-prod.command rebuild",restrict ssh-ed25519 AAAA... outside-publish
#
# so nothing sent from here can change what runs there. The server deploys
# whatever is on GitHub's main, which is why this pushes first and refuses to
# run with uncommitted or unpushed-elsewhere work.
#
# Where to publish lives outside git, in .publish.local beside this file:
#
#   PUBLISH_SERVER="user@server-host"         # required
#   PUBLISH_KEY="$HOME/.ssh/outside_publish"  # optional; this is the default
#
# Either can also come from the environment, which wins over .publish.local,
# so `PUBLISH_SERVER=other@host ./publish.command` publishes there just once.

set -uo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")" || exit 1

env_server="${PUBLISH_SERVER:-}"
env_key="${PUBLISH_KEY:-}"

# shellcheck source=/dev/null
[ -f .publish.local ] && source .publish.local

SERVER="${env_server:-${PUBLISH_SERVER:-}}"
KEY="${env_key:-${PUBLISH_KEY:-$HOME/.ssh/outside_publish}}"

finish() {
  echo
  # Keep a double-clicked Terminal window open long enough to read.
  [ -t 0 ] && read -n1 -rsp "Press any key to close."
  echo
  exit "$1"
}

fail() { echo "✗ $*" >&2; finish 1; }

[ -n "$SERVER" ] ||
  fail "No server set. Create .publish.local here with PUBLISH_SERVER=\"user@server-host\"."
[ -f "$KEY" ] || fail "No key at $KEY."

branch="$(git rev-parse --abbrev-ref HEAD)" || fail "Not a git checkout."
[ "$branch" = "main" ] || fail "On '$branch', not main. Switch to main to publish."

[ -z "$(git status --porcelain)" ] ||
  fail "Uncommitted changes. Commit or set them aside first — the server only gets what's pushed."

echo "→ Checking GitHub…"
git fetch --quiet origin main || fail "Couldn't reach GitHub."
if ! git merge-base --is-ancestor origin/main HEAD; then
  fail "GitHub's main has commits this checkout doesn't. Pull first."
fi

if [ "$(git rev-parse HEAD)" = "$(git rev-parse origin/main)" ]; then
  echo "  Already pushed."
else
  echo "→ Pushing main…"
  git push origin main || fail "Push failed."
fi

echo "→ Publishing $(git rev-parse --short HEAD) on ${SERVER}…"
echo
# The server ignores any command sent and runs its own; output streams back.
ssh -i "$KEY" \
    -o IdentitiesOnly=yes \
    -o AddKeysToAgent=yes \
    -o UseKeychain=yes \
    -o ConnectTimeout=10 \
    -o ServerAliveInterval=30 \
    "$SERVER"
status=$?

echo
if [ "$status" -eq 0 ]; then
  echo "✓ Published."
else
  echo "✗ The server reported a problem (exit $status). See the output above."
fi
finish "$status"
