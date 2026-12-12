#!/usr/bin/env bash
# Temporary validation helper (not part of the upstream PR).
# Restores the two production files to upstream while keeping the new
# regression test, so the same test runs against unmodified behaviour.
set -euo pipefail
upstream=181205c73e9a8bd6bc6a5fc0657579861578d3b4
files=(crates/vm-host-interface/vm-host-interface.json packages/build-tools/bridge-src/builtins/child-process.ts)
git checkout "$upstream" -- "${files[@]}"
for f in "${files[@]}"; do git diff --quiet "$upstream" -- "$f"; done
grep -q 'async child processes accept arguments up to maxProcessArgvBytes' packages/core/tests/host-function-globals.test.ts
echo "baseline: production files restored to upstream $upstream; regression test kept"
