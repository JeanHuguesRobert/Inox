---
title: Inox stack-return trampoline — experimental evidence
author: GPT-6.2 under Jean Hugues Noël Robert's direction
affiliation: unknown
date: 2026-12-24
last_modified_at: 2026-12-24
license: unknown
language: en
status: working-paper
document_role: source
document_kind: experimental-report
visibility: public
lifecycle_state: working
update_policy: UP-DEFAULT-REVIEWED
canonical_url: https://github.com/JeanHuguesRobert/Inox/blob/master/experiments/stack-trampoline-20261224/README.md
last_stamped_at: unknown
provenance:
  origin_type: repository
  origin_repository: JeanHuguesRobert/Inox
  origin_ref: 54101c91a89a117c5aeb4674537807b4f8dc4f8d
  origin_date: 2026-12-24
  derived_from: []
review:
  status: unreviewed
  reviewed_by: []
---

# Stack-return trampoline — experimental evidence

Companion to [A collection as an execution stack](../../research/inox-stack-trampoline.md). This directory is a frozen experiment, not an installed runtime, a release, or a new language specification.

## Reproduction

Use a disposable checkout of base commit `54101c91a89a117c5aeb4674537807b4f8dc4f8d` with the usual Inox build dependencies installed. Let `E` be the absolute path to this evidence directory in a separate checkout of the publication. From the disposable checkout:

```sh
git apply "$E/stack-return.patch"
cp "$E/test-stack-context.js" scripts/test-stack-context.js
npm run build
node scripts/test-stack-context.js
node scripts/test-stack-mutation.js
node scripts/test-stack-growth-threshold.js
node scripts/test-target-generation.js
```

The stack-context test constructs five direct VM fixtures and runs seven positive source programs and seven expected-failure source programs in each of historical JS, generated C++ Normal and generated C++ Fast. Native builds use `g++ -std=c++17 -O2` with `-DINOX_FAST` added for Fast. Refusals require the intended diagnostic and failed process exit; they are not successful executions of the forbidden operation. `--js-only` selects the JS subset. The exact final results are in the four qualification logs; see `manifest.json` for counts and remaining work.

The earlier candidate is retained in `first-candidate.patch` (apply independently to the same base); it is evidence of a measured regression, not a recommended implementation. `performance-first.json` and `performance-final.json` preserve all ten CPU and wall samples per profile and workload, with equal dispatch counts or cycles. The collection cycle is internal `stack_push` + `stack_pop`, not a language-level throughput measurement.

To reproduce the native measurements, generate the C++ source in each separate baseline/candidate checkout (`node builds/inox.js --build-targets`). Insert `benchmark-probe.cpp.inc` immediately after the opening brace of `static int native_cli_run( const char* source, const char* filename, bool expression ){`. Compile the resulting source with `g++ -std=c++17 -O3 -DINOX_FAST builds/inox.cpp -o inox-bench`. Run `taskset -c 1 ./inox-bench -e mips-4096` and `taskset -c 1 ./inox-bench -e collection-cycle` with matched conditions and ABBA process order. Each process emits five measured samples after warm-up; the arithmetic workload contains 39,995,785 dispatches per sample, the collection workload 2,000,000 push/pop cycles and verifies the checksum and empty final stack. The exact historical generated-source digests are recorded in `manifest.json`; harmless extraction/build differences may change these digests in another environment. No claim is made for every public collection API or for a different CPU/compiler.

The patch is published to make the experiment inspectable and reproducible. Do not treat it as a production update: destructive control abandonment and low-level bypass access remain unqualified, actor suspension is explicitly refused, and broad regression qualification is incomplete. See the report for the supported domain.
