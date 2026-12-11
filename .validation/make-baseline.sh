#!/usr/bin/env bash
# Temporary validation helper (not part of the upstream PR).
# Restores the upstream (pre-fix) kernelTimerArm arm while keeping the new
# regression tests, so the same tests can be run against unmodified behaviour.
set -euo pipefail
upstream=181205c73e9a8bd6bc6a5fc0657579861578d3b4
file=crates/executor-v8-runtime/src/javascript.rs
perl -0pi -e 's/            "kernelTimerArm" => match args\.first\(\)\.and_then\(Value::as_u64\) \{\n                Some\(timer_id\) => match self\.arm_kernel_timer\(timer_id\) \{\n                    Ok\(\(\)\) => Value::Null,\n                    Err\(error\) => timer_dispatch_error\(error\),\n                \},\n                None => Value::Null,\n            \},/            "kernelTimerArm" => {\n                if let Some(timer_id) = args.first().and_then(Value::as_u64) {\n                    if let Err(error) = self.arm_kernel_timer(timer_id) {\n                        return timer_dispatch_error(error);\n                    }\n                }\n                Value::Null\n            }/' "$file"
# Relative to upstream, the file must now differ only by the added test.
removed=$(git diff "$upstream" -- "$file" | grep -c '^-[^-]' || true)
added=$(git diff "$upstream" -- "$file" | grep -c '^+[^+]' || true)
test "$removed" = 0 || { echo "baseline still differs from upstream production code"; exit 1; }
test "$added" = 18 || { echo "expected only the 18-line regression test (excluding its blank line), got $added added lines"; exit 1; }
grep -q 'fn kernel_timer_arm_errors_are_encoded_dispatch_errors' "$file"
echo "baseline: kernelTimerArm restored to upstream $upstream; regression test kept"
