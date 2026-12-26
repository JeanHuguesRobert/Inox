---
title: "Inox Fast — materializations and experimental performance"
author: GPT-6.2 under Jean Hugues Noël Robert's direction
affiliation: unknown
date: 2026-12-24
last_modified_at: 2026-12-26
license: unknown
language: en
status: working-paper
document_role: source
document_kind: experimental-report
visibility: public
lifecycle_state: working
update_policy: UP-DEFAULT-REVIEWED
canonical_url: https://github.com/JeanHuguesRobert/Inox/blob/master/research/inox-fast-materializations.md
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

# Inox Fast — materializations and experimental performance

This research report consolidates the 22–24 December 2026 work on [Inox #42](https://github.com/JeanHuguesRobert/Inox/issues/42) and the related [JavascriptInox #41](https://github.com/JeanHuguesRobert/Inox/issues/41). It distinguishes published fixes, bounded experimental evidence, and proposed next work. The baseline is master `5d73b84482a5f82d3c6f806772e1748b8e471ebd`. The [AbstractInox contract](abstract-inox-contract.md) remains the semantic reference. The experimental variants are retained as evidence. The direct-stack JavascriptInox implementation is now integrated in [44e2720](https://github.com/JeanHuguesRobert/Inox/commit/44e2720b25991732c49d5589599b75f4450fa38a); no new runtime deployment or binary release is asserted.

## Design commitments

* One dynamically typed language, multiple materializations. On 24 December the Principal explicitly rejected static typing for Inox. Compiling a verb does not imply static typing of its interface. Internal specialization is an option only if observable dynamic behavior is preserved.
* Keep actor data and control stacks directly addressed; do not introduce a forwarding indirection or extra hot-path test for each push, pop, call, or return. Relocation at an existing reservation/suspension boundary is a separate matter.
* Qualify performance non-regression alongside semantic correctness, especially Fast. A confirmed regression requires investigation; a deliberate tradeoff requires the Principal's decision ([952950b](https://github.com/JeanHuguesRobert/Inox/commit/952950b)).
* Separate diagnostics and measurement from the language semantics. A metered execution mandate is a different contract from a local unmetered Fast calculation.
* Favor target-specific simplification: exploit native references and GC in JS, compact Cells and registers in C++, and linear memory in Wasm. Keep portable continuation data independent of a particular stack representation.

## 1. Canonical native progress

The mainline repairs include ownership and allocation fixes, return continuations, FATAL versus recoverable raise, direct execution stacks, optional instruction instrumentation, and two recent memory fixes:

| Commit | Effect |
|---|---|
| [f3e522f](https://github.com/JeanHuguesRobert/Inox/commit/f3e522f) | Preserve directly addressed actor stacks. |
| [14635e2](https://github.com/JeanHuguesRobert/Inox/commit/14635e2) | Separate optional instrumentation from stack reservations. |
| [0b32d8e](https://github.com/JeanHuguesRobert/Inox/commit/0b32d8e) | Distinguish contiguous malloc chunk bounds from diagnostic address envelope. |
| [5d73b84](https://github.com/JeanHuguesRobert/Inox/commit/5d73b84) | Compile out per-access arena diagnostics in static Fast while preserving allocator checks. |

Windows x86 malloc regression: former faulty raw bulk and single allocation cases failed before unsafe writes; the corrected Normal and Fast fixtures passed 4/4 each. Matched MSVC benchmark medians 179.44 vs 190.58 wall MIPS under variable load do not establish a regression or a speedup. Full Windows L9 and sanitizer qualification remain open. See [Windows evidence](https://github.com/JeanHuguesRobert/Inox/issues/42#issuecomment-8031547115).

On Fracta2 (ARM64 Neoverse-N1, GCC 13.3, `-O3 -DINOX_FAST`, CPU 1), a controlled experiment removed the native arena bounds check at each `to_ptr`. It exercised the real Inox interpreter, with independently known instruction counts and no active instrumentation. The paired wall-time medians were:

| Arithmetic groups per invocation | Checked MIPS | Unchecked MIPS |
|---:|---:|---:|
| 4,096 | 113.83 | 199.51 |
| 1,000,000 | 112.97 | 195.17 |

Removing the checks gives approximately 73–75% more throughput; this change is now canonical. Reported tests at that revision included bootstrap, CLI, L9/host, TCP/HTTP, target generation and 66/66 targeted differential Fast cases. This is not a full release qualification.

In a **separate, unmerged** experiment using the same fixed low arena address, the compact arithmetic benchmark compared dynamic relative addressing, a constant base, and an absolute Cell index. Wall MIPS (three-way campaign):

| Address model | 4,096 groups | 1,000,000 groups |
|---|---:|---:|
| Dynamic relative base | 200.13 | 197.10 |
| Constant base | 233.29 | 232.58 |
| Absolute Cell index | 269.00 | 269.16 |

Absolute indexing removes base addition, but needs a full audit of valid ranges, zero, allocation and image/host-pointer assumptions. The prototype was smoke-tested; do not infer general parity. Separate whole-Cell copy/reset experiments found mixed outcomes by operation and addressing mode, not a universal advantage for 64-bit transfers. Native-pointer IP/TOS/CSP, top-of-stack register caching, and a matched historical ThinkPad qualification remain open.

## 2. JavascriptInox: remove unnecessary indirection

The independent JS-object experiment originally appended stack Cells to a global address array. Popping removed only the stack index, not the global reference. Reusing the logical slots made detached containers collectible, and direct `swap` avoided copies. Next, direct JS references replaced stack indices; autonomous frames integrated the scopes and entry previously held in Maps; empty local scopes became lazy. Finally, direct host invocation eliminated two artificial wrapper Cells per call. The successive results below describe the historical experimental variants, before the final integration.

Selected matched campaign CPU medians (MIPS):

| Workload | Indexed reusable data | Direct data | Direct data + control |
|---|---:|---:|---:|
| Arithmetic | 28.64 | 34.00 | 26.48 |
| Swap | 59.61 | 64.06 | 60.31 |
| Dup/drop | 29.36 | 32.22 | 32.16 |
| Calls | 11.43 | 12.07 | 11.33 |

In the call-heavy workload the direct control stack reduced retained Cells from 262,336 to 128 and post-GC heap growth from ~15.6 MB to ~8.5 KB. The remaining 128 Cells came from invocation wrappers.

| Workload | External frame Map | Embedded scopes | Lazy embedded scopes |
|---|---:|---:|---:|
| Calls | 12.38 | 24.56 | 35.15 |
| Local variables | 14.48 | 22.33 | 22.54 |

| Workload | Lazy frames + wrappers | Reusable wrapper | Direct invocation | Direct + frame pool |
|---|---:|---:|---:|---:|
| Calls | 33.21 | 34.63 | 44.56 | 32.31 |
| Local variables | 21.02 | 21.94 | 26.36 | 21.99 |
| Arithmetic | 28.00 | 17.55 | 33.03 | 32.42 |
| Swap | 63.56 | 34.49 | 66.06 | 65.84 |
| Dup/drop | 30.26 | 18.61 | 32.83 | 31.36 |

Here useful body dispatches exclude the two wrapper dispatches, so work is comparable. In the short invocation campaign (65,536 invocations per sample), direct invocation retained zero extra Cells versus 131,072 with the wrappers. Manual frame pooling was slower than fresh small object allocation in these workloads. The reusable trampoline also regressed on non-call workloads. The implementation mechanism underlying V8's advantage is not isolated.

The direct candidate passed the same 52 targeted tests, including graph capture, continuations and event waits. Canonical-to-candidate and candidate-to-canonical continuation transfers passed at 19 instruction boundaries per direction for a nested call with a shared box mutation, preserving result 108 and relocating code. These results do not cover the full suite or arbitrary suspended host calls. The experimental host invocation lost two counted steps; the integrated version resolves this by preserving both historical boundary charges without the wrapper Cells. See [candidate patch and samples](https://github.com/JeanHuguesRobert/Inox/blob/54101c91a89a117c5aeb4674537807b4f8dc4f8d/experiments/fast-20261224/README.md).

### Integrated JavascriptInox — 24 December

[Commit 44e2720](https://github.com/JeanHuguesRobert/Inox/commit/44e2720b25991732c49d5589599b75f4450fa38a) integrates direct stacks, autonomous frames with lazy local scopes and direct synchronous invocation. It preserves the two historical invocation budget charges at the boundaries, portable continuation metering and wire format. A computed diagnostic frame view preserves existing `frames.size` consumers without a maintained frame Map. The final implementation preserves saved-control container copying and the historical invalid-swap partial-pop behavior; `peek()` exposes a borrowed container, not stable physical identity across stack operations.

Final qualification on the exact integrated source: **329 passed, five existing skips, zero failed or cancelled** across 38 resumable jobs. This includes the shared L9 subset, source control, partial capture, graph continuations and event waits, compiled-host tests and the web-table consumer. The source-control tests now observe actual control-stack pushes rather than allocations as a depth proxy. A further 45 matched boundary probes preserved the legacy synchronous invocation budget/error observations. Post-application smoke: 21/21. The five skipped cases are existing unported or representation-specific contracts, not new failures.

Final matched CPU medians, Fracta2/ARM64 CPU 1, Node 26.13.1, ten samples per version after warmup, independently counted useful body work with identical historical charged counts:

| Workload | Baseline MIPS | Integrated MIPS | Ratio |
|---|---:|---:|---:|
| Calls | 9.00 | 45.28 | 5.03x |
| Locals | 6.50 | 26.33 | 4.05x |
| Arithmetic | 31.65 | 34.96 | 1.10x |
| Swap | 3.10 | 64.53 | 20.84x |
| Dup/drop | 29.12 | 31.98 | 1.10x |

Arithmetic and duplication sample ranges overlap; no confirmed regression, nor established speedup on those two workloads. All five integrated workloads retained zero additional global Cells, versus 524,480 / 1,310,912 / 786,624 / 2,097,344 / 524,480 respectively in the baseline. This is measured retention, not a claim of zero transient allocations or universally bounded memory. See [final qualification and measurements](https://github.com/JeanHuguesRobert/Inox/blob/54101c91a89a117c5aeb4674537807b4f8dc4f8d/experiments/fast-20261224/integration/qualification.json) and [raw samples](https://github.com/JeanHuguesRobert/Inox/blob/54101c91a89a117c5aeb4674537807b4f8dc4f8d/experiments/fast-20261224/integration/samples.jsonl).

### Static Fast for JavaScript

A separate source specialization removes the global `steps/maxSteps` counter/check, the finite-slice counter, or both, without a per-instruction mode branch. The no-slice variants reject finite slices before execution. Event wait and invalid IP handling are retained.

| Workload | Checked | No slice | No budget | Neither (Fast) |
|---|---:|---:|---:|---:|
| Calls | 45.80 | 44.70 | 46.11 | 45.97 |
| Locals | 26.51 | 26.09 | 26.85 | 27.17 |
| Arithmetic | 34.36 | 34.81 | 34.63 | 36.36 |
| Swap | 66.68 | 70.20 | 72.09 | 74.20 |
| Dup/drop | 33.32 | 33.05 | 32.48 | 33.63 |

The greatest observed gain is ~11% (swap), with smaller or overlapping differences elsewhere. All four variants passed focused budget/slice contract checks. The unmetered variant must not masquerade as a metered COP handler or serialize a fictitious metered budget. For such execution retain the counted path.

JS campaigns used Node 26.13.1 on Fracta2, CPU 1, two warmup and five timed samples per fresh process in mirrored order (ten measured samples per reported variant). These are separate campaigns; do not divide different revisions' medians to claim a controlled speedup. Allocation, JIT compilation and GC are included as appropriate to the measured scope.

## 3. WebAssembly: an executable kernel, not yet WasmInox

A freestanding C kernel, with eight-byte Cells and literal/add/drop/dup/swap/call/return operations, was compiled to native ARM64 and Wasm32. It performs no host calls during dispatch and uses a fixed 64 MiB Wasm memory. The equivalent typed-array JS kernel is a third comparison. Native return pointers are host-width (64-bit on ARM64, 32-bit on Wasm); compilers and representation optimizations differ.

| Kernel dispatches/s (millions) | GCC native | Clang native | Wasm/V8 | JS typed array |
|---|---:|---:|---:|---:|
| Arithmetic | 626.74 | 517.54 | 304.40 | 185.68 |
| Swap | 496.40 | 373.84 | 605.83 | 156.09 |
| Dup/drop | 660.31 | 424.67 | 312.16 | 169.97 |
| Calls | 624.36 | 396.71 | 304.40 | 156.81 |

Node 26.13.1 / V8 14.6 on Fracta2, Clang 17 `-O3`, GCC 13.3 `-O3`, 39,995,785 independently counted kernel dispatches per sample. The Wasm module runs in Node, not a measured browser. These numbers must not be presented as full Inox VM MIPS. The swap outlier is real in this controlled kernel; its cause has not been qualified.

### Dispatch strategies

| Workload | `br_table` | `call_indirect` | `return_call_indirect` with memory state | Tail dispatch with parameters |
|---|---:|---:|---:|---:|
| Arithmetic | 301.81 | 228.64 | 118.16 | 147.53 |
| Swap | 601.18 | 243.49 | 95.88 | 115.14 |
| Dup/drop | 310.39 | 131.26 | 142.65 | 218.73 |
| Calls | 301.54 | 81.46 | 142.14 | 190.35 |

The last column belongs to a separately paired campaign in which `br_table` again reached 303.78/599.30/310.22/303.64 MIPS. Assembly confirmed the corresponding Wasm instructions. Scalarization, inlining, parameter transfer and dispatch differ together; this is not isolated opcode latency. The central switch wins for this seven-operation kernel. Evaluate a realistic large primitive table and varied workloads before selecting the architecture of the full VM.

Sources and per-sample measurements are in [the frozen campaign directory](https://github.com/JeanHuguesRobert/Inox/blob/54101c91a89a117c5aeb4674537807b4f8dc4f8d/experiments/fast-20261224/README.md). C++ generation and a historical AssemblyScript generation path already exist in `lib/inox.ts`; target generation is tested, but a full Wasm build is not yet demonstrated. Start with C++/Emscripten, then compare the real `run()` and optimize the memory backend. Wasm's i32 addressing and i64 transfers are promising; the host ABI and dynamic function signatures need qualification.

## 4. The next exploration: from interpretation toward compilation

The key is the real `run()` loop, which dispatches Cell type and then primitive name. Study native register residency, top-of-stack caching, computed goto and direct threading, selectively inlined hot primitives and generated super-instructions. Then explore opportunistic compilation of verbs or traces while preserving dynamic semantics and the ability to reconstruct continuation state at the chosen boundaries. Measure equal semantic work rather than rewarding the execution of unnecessary instructions.

Related work as potential knowledge and cooperation sources:

* [Gforth dynamic superinstructions](https://gforth.org/manual/Dynamic-Superinstructions.html): native fragment copying and eliminated dispatch.
* [Factor](https://factorcode.org/): dynamically typed concatenative compilation; its [static stack-effect inference](https://docs.factorcode.org/content/article-inference.html) is not an Inox requirement.
* [Self](https://bibliography.selflanguage.org/urs-thesis.html), [LuaJIT](https://luajit.org/luajit.html), [PyPy](https://doc.pypy.org/architecture.html), [V8 Maglev](https://v8.dev/blog/maglev): dynamic feedback, trace compilation and adaptive execution.
* [BeamAsm](https://www.erlang.org/docs/26/apps/erts/beamasm.html): load-time native code generation for dynamic Erlang. BEAM integration remains deferred, as does ESP32/Micro work.

## 5. Dormancy and recovery — 26 December 2026

Following the Principal's Super Agile clarification, the completed
24 December campaign is removed from the current working tree, not
from Git history. Its 25 tracked files are preserved at immutable
commit [54101c9](https://github.com/JeanHuguesRobert/Inox/tree/54101c91a89a117c5aeb4674537807b4f8dc4f8d/experiments/fast-20261224).
An extraction using Git archive was checked byte-for-byte against all
25 files before removal. The measurements and conclusions in this
report remain available; the links above now identify the historical
evidence directly. This is a local-to-mainline lifecycle decision,
not a new result or rejection of the research.

| Work (existing owners #41/#42) | Disposition and condition for resumption |
| --- | --- |
| Native relative/constant/absolute arena variants | Parked; resume when addressing is an active performance priority and a real VM comparison plus allocator, address-range and image/host-pointer qualification can be undertaken. No new feature flag. |
| JS static Fast, no-slice and unmetered variants | Parked; resume when measured local execution needs justify a specialization and its budget/slice contract is explicit. No flag added to the active JavascriptInox runner. |
| Wasm kernel and dispatch variants | Parked; resume when the full Wasm materialization becomes an active work item. Retain kernel results as historical evidence, not an active runtime. |
| Pre-integration direct-stack JS and native bounds-check variants | Historical prototypes superseded by canonical implementations (44e2720 and 5d73b84). No second implementation to maintain. |

To recover all historical campaign files in a scratch directory,
without switching the current checkout or restoring old production code:

```sh
mkdir -p /tmp/inox-fast-research
git archive 54101c91a89a117c5aeb4674537807b4f8dc4f8d experiments/fast-20261224 \
  | tar -xf - -C /tmp/inox-fast-research
```

A resumed implementation is reconciled with current master. Do not
apply old diagnostic patches blindly or convert parked experiments
into flags merely to preserve them. The active stack/coroutine
research and the shared continuation-path flag are unaffected.
See [Inox #41](https://github.com/JeanHuguesRobert/Inox/issues/41)
and [#42](https://github.com/JeanHuguesRobert/Inox/issues/42).

## 6. Boundaries of this publication

This is design-in-the-open research evidence, not a new binary release or a claim that the prototypes are equivalent to the full reference engine. The active priorities are the stack and control work and remaining conformance coverage beyond the qualified shared subset. The native addressing alternatives, optional JavascriptInox static-Fast profile and Wasm kernels are parked as recorded above; their qualification is conditional on resumption, not an active commitment. The static typing rejection is a design direction, not a change to the physical representation of Cells or an obligation to infer types.
