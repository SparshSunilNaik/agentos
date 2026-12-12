#!/usr/bin/env bash
# Temporary validation helper (not part of the upstream PR).
# Reverts only the production fix in process_events.rs to upstream, keeping the
# new regression tests, so the same tests can run against unmodified behaviour.
set -euo pipefail
upstream=181205c73e9a8bd6bc6a5fc0657579861578d3b4
file=crates/vm/src/execution/process_events.rs
git diff "$upstream" -- "$file" | git apply -R
git diff --quiet "$upstream" -- "$file"
grep -q 'disposing a VM does not wait for a host function that has not settled' packages/core/tests/shared-sidecar-callback-isolation.test.ts
test -f packages/core/tests/fixtures/shared-sidecar-pending-host-function-exit-script.mjs
echo "baseline: $file restored to upstream $upstream; regression tests kept"
