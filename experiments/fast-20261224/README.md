---
title: "Inox Fast — frozen experiment campaign, 24 December 2026"
author: GPT-6.2 under Jean Hugues Noël Robert's direction
affiliation: unknown
date: 2026-12-24
last_modified_at: 2026-12-24
license: unknown
language: en
status: working-paper
document_role: trail
document_kind: experiment-evidence
visibility: public
lifecycle_state: working
update_policy: UP-DEFAULT-REVIEWED
canonical_url: https://github.com/JeanHuguesRobert/Inox/blob/master/experiments/fast-20261224/README.md
last_stamped_at: unknown
provenance:
  origin_type: repository
  origin_repository: JeanHuguesRobert/Inox
  origin_ref: 5d73b84482a5f82d3c6f806772e1748b8e471ebd
  origin_date: 2026-12-24
  derived_from: []
review:
  status: unreviewed
  reviewed_by: []
---

# Inox Fast — experimental evidence

A frozen campaign, not an installed runtime. See the [research report](../../research/inox-fast-materializations.md) and [Inox #42](https://github.com/JeanHuguesRobert/Inox/issues/42). `samples.csv` preserves extracted individual numerical records (including JS warmups, marked as such). Different campaigns have different workloads, counts, denominators, and representations. Compare matching campaign/file variants, excluding warmup, before interpreting medians. Empty fields denote unavailable values; a zero instruction count in an unmetered JS profile is not zero useful work. Kernel dispatches are not full-VM MIPS.

## Reproduction on a disposable checkout

Never apply the candidate patch to a live checkout merely to run a benchmark. Base commit: `5d73b84482a5f82d3c6f806772e1748b8e471ebd`.

### JavaScript

`javascript/direct-candidate.patch` is the accumulated direct stack, lazy frame, direct invocation candidate with representation-specific continuation and test adapters. It is a historical prototype, not the integrated source; the final implementation is commit `44e2720` and preserves historical host budget charges. In a separate checkout at the base, run `git apply --check` followed by `git apply` on that patch, then run the targeted JavascriptInox tests. The standalone measured `checked.mjs` and its three source deltas permit static-Fast experiments without touching the actual runner:

```sh
cd javascript
for variant in noslice unmetered fast; do
  cp checked.mjs "$variant.mjs"
  patch "$variant.mjs" < "$variant.patch"
done
node boundaries.mjs
for workload in calls locals mips swap dups; do
  for variant in checked noslice unmetered fast fast unmetered noslice checked; do
    taskset -c 1 node --expose-gc --max-old-space-size=512 bench.mjs "$workload" "$variant"
  done
done
```

The CPU pin is an example matching the original machine, not a required universal CPU number. For the targeted continuation test set, run the six suites `toy-runner.test.js`, `captured-graph.test.js`, `graph-continuation.test.js`, `graph-event-wait.test.mjs`, `definition-source.test.js`, and `graph-cache.test.js` under `experiments/javascript-inox/` in the patched disposable checkout. The final integrated variant has a separate completed qualification below. JS version: Node 26.13.1.

### Native arena

`native/` contains diagnostic patches relative to generated C++: check-cost baseline `0b32d8e`, base-cost baseline `5d73b84`. Generate `builds/inox.cpp` with `npm run build` and `node builds/inox.js --build-targets` in a disposable checkout at the corresponding commit. Apply a patch to a copy of the generated C++ (not the reference source), compile with `g++ -std=c++17 -O3 -DINOX_FAST builds/<variant>.cpp -o <variant>`, then run `<variant> -e mips-4096` or `mips-1000000` from the repository root with the minimal bootstrap. Patches contain the actual synthetic arithmetic harness; absolute and fixed-base variants are not full-runtime qualified. Compiler GCC 13.3 on ARM64.

### Wasm

`wasm/kernel.c` is the common native/Wasm kernel; `bench.c` and `bench-kernel.mjs` are the native and Wasm/typed-array harnesses. `dispatch.c` and `tailreg.c` implement the alternate dispatch modes. Compile with a Clang/LLVM installation supporting Wasm and tail calls (campaign: Clang 17):

```sh
cd wasm
# All modules are freestanding, with exported run and memory.
clang --target=wasm32 -O3 -nostdlib -Wl,--no-entry -Wl,--export=run \
  -Wl,--export-memory -Wl,--initial-memory=67108864 -Wl,--max-memory=67108864 \
  kernel.c -o kernel.wasm
for mode in 0 1 2; do
  clang --target=wasm32 -O3 -nostdlib -mtail-call -DMODE="$mode" \
    -Wl,--no-entry -Wl,--export=run -Wl,--export-memory \
    -Wl,--initial-memory=67108864 -Wl,--max-memory=67108864 \
    dispatch.c -o "dispatch-$mode.wasm"
done
clang --target=wasm32 -O3 -nostdlib -mtail-call \
  -Wl,--no-entry -Wl,--export=run -Wl,--export-memory \
  -Wl,--initial-memory=67108864 -Wl,--max-memory=67108864 \
  tailreg.c -o dispatch-3.wasm
gcc -std=c11 -O3 kernel.c bench.c -o native
for kind in 0 1 2 3; do
  ./native "$kind" 4096
  node bench-kernel.mjs "$kind" 4096 wasm
  node bench-kernel.mjs "$kind" 4096 js
  for mode in 0 1 2 3; do
    node bench-dispatch.mjs "$kind" 4096 wasm "dispatch-$mode.wasm"
  done
done
```

Repeat with alternating order and fixed CPU, same compiler/host conditions, and report dispersion as well as medians. The code checks arithmetic and final data/control stack values. `kind`: 0 arithmetic, 1 swap, 2 duplication/drop, 3 calls/returns. The kernel is not an Inox conformance fixture.


### Integrated JavascriptInox comparison

`integration/` preserves the final matched measurements and a machine-readable qualification summary with per-job commands, counts and log digests. The complete raw qualification logs and original manifests remain archived locally; the published summary omits local working-directory paths. To reproduce the benchmark, in a disposable copy of `integration/` use the exact source at each revision:

```sh
git -C /path/to/Inox show 5d73b84482a5f82d3c6f806772e1748b8e471ebd:experiments/javascript-inox/toy-runner.js > baseline.mjs
git -C /path/to/Inox show 44e2720b25991732c49d5589599b75f4450fa38a:experiments/javascript-inox/toy-runner.js > direct.mjs
sha256sum -c benchmark-source.sha256
for workload in calls locals mips swap dups; do
  for variant in baseline direct direct baseline; do
    taskset -c 1 node --expose-gc --max-old-space-size=512 bench.mjs "$workload" "$variant"
  done
done
```

Both profiles are metered identically, including the two historical host-boundary charges. The benchmark denominator is useful body dispatches. For qualification, check out `44e2720`, run `npm run build`, then execute the `argv` arrays in `integration/qualification.json` from that checkout. The `execution_ms` values are per-job limits, not language semantics or a global campaign timeout. The final campaign contains 334 cases, of which 329 passed and five retain their historical skip status. This is not a claim of complete AbstractInox implementation.
