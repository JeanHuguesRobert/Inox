---
canonical_url: https://github.com/JeanHuguesRobert/Inox/blob/master/README.md
last_stamped_at: 2026-05-21T00:00:00.000Z
last_modified_at: 2026-12-24
title: The Iɴᴏx programming language
author: unknown
affiliation: unknown
date: null
license: unknown
status: working-paper
document_role: index
document_kind: readme
visibility: public
lifecycle_state: active
language: en
update_policy: UP-DEFAULT-REVIEWED
provenance:
  origin_type: unknown
  origin_repository: unknown
  origin_ref: unknown
  origin_date: unknown
  derived_from: []
review:
  status: unreviewed
  reviewed_by: []
---
# The Iɴᴏx programming language

> *« Le style, c'est l'homme »* — Buffon, 1753.  
> *Programming with style.*

Iɴᴏx is a concatenative script language designed for **edge computing, IoT, and ML-era distributed systems**. It is the intended runtime substrate for the agents and nodes of the future FractaVolta network — working name *Fractanet* — and aims, over time, to descend from comfortable hosts (Node.js, Deno, browsers) all the way down to bare metal on microcontrollers like the ESP32.

Started in June 2021. Inox now has a working historical TypeScript implementation, a restored native C++ runtime on Linux ARM64, and an independent experimental JavaScript-native materialization. The [AbstractInox contract](research/abstract-inox-contract.md) defines their common observable semantics without requiring an identical physical representation. The project is still in development: usable profiles and demonstrated capabilities coexist with incomplete cross-runtime conformance and unimplemented targets.

---

## Inox in the corpus

Inox is the **language and runtime substrate** of a multi-repository public corpus that operationalises the [DHITL](https://github.com/JeanHuguesRobert/marenostrum/blob/main/research/DHITL.md) AI Safety anti-capture proposal.

| Repository | Role |
|---|---|
| [MareNostrum](https://github.com/JeanHuguesRobert/marenostrum) | Strategic framework. CXU specification, DHITL axiom, Mediterranean solar commons. |
| [FractaVolta](https://github.com/JeanHuguesRobert/FractaVolta) | Engineering firm + software publisher + stack operator. EPN, DC-native nodes, PGN, IPN, Mariani Village. |
| [Cogentia](https://github.com/JeanHuguesRobert/cogentia) | Cognitive infrastructure tooling. `cogentia.js` CLI, Cogentia Commons methodology, continuation protocol. |
| [inseme](https://github.com/JeanHuguesRobert/inseme) | Platform — COP runtime, briques, Kudocracy.Survey, Inseme Agora, Ophélia AI mediator, Atlas of Biodiversity. |
| [barons-Mariani](https://github.com/JeanHuguesRobert/barons-Mariani) | Political and institutional framework. Plan 2038, *Discours de la seconde méthode*. |
| **Inox** | **Language and runtime substrate. Concatenative stack VM, strict control/data plane separation, designed for nodes of the future *Fractanet*. TypeScript and native C++ today, experimental JavascriptInox, with WASM and ESP32 among the prospective targets.** |
| [Ubikia](https://github.com/JeanHuguesRobert/ubikia) | Editorial derivation and publication layer. Source-first derived products, personas, platform packages, and publication ledger. |

Inox is **not yet** the general-purpose runtime of the other repositories, which still rely primarily on JavaScript and TypeScript. Experimental Inox/COP execution and migration have already been demonstrated ([#41](https://github.com/JeanHuguesRobert/Inox/issues/41#issuecomment-7657737445)). The vocation is to replace JS progressively where useful, starting at the edge — small, autonomous, traceable nodes that coordinate without a capturable centre. That is the same architectural question the corpus asks at five other scales: at the network level via [Patent US7606221B2](https://patents.google.com/patent/US7606221B2/en), at the territory level via [VIGILIA](https://github.com/JeanHuguesRobert/barons-Mariani/blob/main/research/vigilia.md), at the individual level via [Cogentia](https://github.com/JeanHuguesRobert/cogentia), at the governance level via [DHITL](https://github.com/JeanHuguesRobert/marenostrum/blob/main/research/DHITL.md), and at the energy level via [the Energy Packet Network](https://github.com/JeanHuguesRobert/FractaVolta/blob/main/research/UNCONSCIOUS_GRID.md).

The strict separation between **control plane** and **data plane** in Inox is the same architectural idea as the EPN's separation between routing protocol (commons) and operation (diverse), expressed at the language level. The corpus's [UNCONSCIOUS_GRID §8](https://github.com/JeanHuguesRobert/FractaVolta/blob/main/research/UNCONSCIOUS_GRID.md) names this pattern across layers; Inox is its language-level instance.

The corpus's **Rossignol criterion** — a dispositif is a valid procedural stabiliser iff it can produce a Rossignol, a *point d'attestation exposable hors-cadre* — is applied reflexively to Inox itself in [`research/test_critere_rossignol_inox.md`](research/test_critere_rossignol_inox.md) (v0.1 working note). The test reveals that a layered dispositif carries **multiple superposed Rossignols**, and shifts the relevant question from *does it have one?* to *which one is its highest living attestation?*

## Quick Orientation

- [`research/index.md`](research/index.md) — generated document catalog
- [`research/corpus-status.md`](research/corpus-status.md) — generated status, backlinks, and navigation checks
- [`research/inox-stack-trampoline.md`](research/inox-stack-trampoline.md) — experimental return trampoline: a collection as an execution stack, with ordinary continuations and measured boundary costs
- [`research/inox-logical-control.md`](research/inox-logical-control.md) — opt-in logical Ranges, unification and generic choice/backtracking control; Horn-clause resolution as an application
- [`research/inox-spec.md`](research/inox-spec.md) — language-design reference, including historical design passages
- [`research/abstract-inox-contract.md`](research/abstract-inox-contract.md) — common observable semantics across materializations
- [`research/inox-images-lineages-and-hibernation.md`](research/inox-images-lineages-and-hibernation.md) — portable semantic images and native materializations
- [`research/histoire-du-developpement-inox-l9.md`](research/histoire-du-developpement-inox-l9.md) — chronologie vérifiable d’Inox et de L9, avant et après les agents de coding
- [`examples/hello.nox`](examples/hello.nox) — smallest working entry point on the default CLI path

---

## What Inox is, in a few lines

- **Concatenative** — verbs are juxtaposed, not nested. Forth lineage, with Smalltalk's message-passing and Erlang's actor-based concurrency.
- **Stack-based virtual machine** — a logical Cell carries a *typed value AND a name*. The historical packed Cell and the Inox Micro portable format use 64 bits; other materializations may use native host representations.
- **Named values** — every value has a name attached; access is by tag rather than by index or pointer identity.
- **Reactive sets** — for distributed dataflow processing. Implementation path from Toubkal-style dataflow toward the [COP Reactive Cognitive Extension](https://github.com/JeanHuguesRobert/inseme/blob/main/packages/cop-core/REACTIVE_COGNITIVE_EXTENSION.md): see [`research/reactive_sets_inox_cop_implementation.md`](research/reactive_sets_inox_cop_implementation.md) (v0.1 working paper). inseme delegates the native runtime of that extension to Inox.
- **Actors** — concurrency, asynchronicity, message passing.
- **Multiple dialects** — prefix, infix, postfix notation; predefined and custom dialects per style.
- **Strict separation of control plane and data plane** — data stays on stacks longer; state machines are expressed natively.

## Current implementation status — 24 December 2026

One language, two functional levels (scripting and L9/system programming), and several materializations:

| Runtime / profile | Current evidence |
|---|---|
| Historical TypeScript | Working Node.js CLI, scripting library and L9. Differential reference for established behavior, subject to evidenced corrections. |
| Native C++ | Restored Linux ARM64 runtime: CLI, L9 tasks, host timers and readiness events, native TCP and minimal HTTP examples; normal and fast execution profiles. [Restoration](https://github.com/JeanHuguesRobert/Inox/commit/da12158), [fast execution](https://github.com/JeanHuguesRobert/Inox/commit/5c875ff). |
| JavascriptInox | Independent experimental host-native materialization, with native JS values, explicit VM state and a growing subset of the shared language. Browser execution and distributed CPS computation demonstrated; full L9 convergence remains open. [#41](https://github.com/JeanHuguesRobert/Inox/issues/41). |
| Inox Micro / images | Host-side executable reference prototype for the portable 8-byte Cell format, content-addressed base images and base-bound delta images. Not yet a qualified ESP32 runtime. [Prototype](tools/inox-image/README.md). |

Quick start (Node.js, after installing dependencies):

```bash
npm run build
node builds/inox.js examples/hello.nox
INOX_WITH_L9=1 node bin/inox.js -e '42 out'
npm run test:micro:host-image
npm run test:javascript-inox
```

The opt-in L9 layer now has tested building blocks for dynamic objects and actors, cooperative tasks and joins, Signal/Semaphore/Mutex/Lock, Outcome/Boxon/Moxon, Parole/Whisper, reusable templates, fork/join and queues. Native host-event and network tests are also available. L9 is no longer merely a bootstrap experiment, but its coverage differs by materialization. Native Reactive Sets and the complete distributed COP integration remain separate work.

### Dated verification milestones

- **3 December:** JavascriptInox campaign recorded 275 passed, five deferred, zero failed; three SIGKILL recovery scenarios succeeded twice. Earlier, computation migrated Fracta2 → ThinkPad → Fracta2 and returned 108. [Evidence and current boundaries](https://github.com/JeanHuguesRobert/Inox/issues/41#issuecomment-7657737445).
- **13 December:** 493 distinct differential TypeScript/C++ conformance cases passed in 24 suites on the recorded candidate; the receiver-last migration was subsequently published on 18 December. [Campaign](https://github.com/JeanHuguesRobert/Inox/issues/34#issuecomment-7679477611), [publication](https://github.com/JeanHuguesRobert/Inox/commit/2a63f02).
- **18 December:** a calibrated six-profile [performance benchmark](https://github.com/JeanHuguesRobert/Inox/issues/42#issuecomment-7841984944) was recorded. Native source-loading correction reduced median full-L9 RSS from 116,964 to 4,572 KiB and startup wall time from 0.47 to 0.26 s on the tested ARM64 configuration. The final targeted native campaign passed CLI 23/23, L9/host 20/20, static-fast 8/8, TCP/HTTP 4/4 and bootstrap 4/4; TypeScript stack relocation 8/8 and target generation also passed. [Evidence](https://github.com/JeanHuguesRobert/Inox/issues/42#issuecomment-7852148036), [fix](https://github.com/JeanHuguesRobert/Inox/commit/e6429ed).

- **24 December:** fixed native malloc raw chunk bounds and compiled out per-access arena diagnostics in static Fast ([0b32d8e](https://github.com/JeanHuguesRobert/Inox/commit/0b32d8e), [5d73b84](https://github.com/JeanHuguesRobert/Inox/commit/5d73b84)). Direct JavaScript stacks, lazy frames and direct host invocation are integrated ([44e2720](https://github.com/JeanHuguesRobert/Inox/commit/44e2720b25991732c49d5589599b75f4450fa38a)): 329 tests passed, five existing skips, zero failures or cancellations; matched call throughput ~5x, swap ~21x, no confirmed regression. The small Wasm dispatch kernel is a parked experiment, not a full runtime. See the [Inox Fast materializations report](research/inox-fast-materializations.md).

These are recorded results at their respective revisions, including the fresh JavascriptInox campaign on 24 December; the full native differential campaign is not yet complete. The full differential requalification after subsequent fixes, remaining allocator investigations, full JavascriptInox L9 convergence, and native Reactive Sets remain open. See [#42](https://github.com/JeanHuguesRobert/Inox/issues/42), [#34](https://github.com/JeanHuguesRobert/Inox/issues/34) and [#40](https://github.com/JeanHuguesRobert/Inox/issues/40).

*Status refresh: GPT-6.2 under Jean Hugues Noël Robert's direction, based on published commits and dated issue receipts.*

The pattern is old (Forth, 1970). The application is new: building **uncapturable computational nodes** that descend gracefully from Node.js to bare metal as the underlying network matures.

## Super Agile: experimental native features (26 December 2026)

The Principal distinguishes integration into the canonical mainline from
activation in a validated runtime. Both validated and experimental builds
come from the current `master` source. Each experimental feature has an
independent numeric `INOX_EXPERIMENTAL_*` C++ preprocessor flag, defaulting to
0. Normal/Fast is a separate build dimension. The disabled branch must
preserve the existing behavior and introduce no run-time dispatch test;
experimental-only primitives and state must also be excluded.

The first flag is `INOX_EXPERIMENTAL_PATH_CONTINUATIONS`. It enables the
[continuation-driven path experiment](experiments/path-continuations-20261225/README.md)
without promoting it to validated behavior. The TypeScript reference
retains its existing behavior at this stage.

From the same checkout (Linux, C++17):

```sh
npm run build
node builds/inox.js --build-targets
g++ -std=c++17 -O2 builds/inox.cpp -o builds/inox-native
g++ -std=c++17 -O2 -DINOX_EXPERIMENTAL_PATH_CONTINUATIONS=1 builds/inox.cpp -o builds/inox-native-experimental
builds/inox-native --features
builds/inox-native-experimental --features
npm run test:native-experimental-features
```

Add `-DINOX_FAST` independently to either compilation. The CLI
`--features` reports the actual compiled mode and flag values, without
executing user code. The regression test builds all eight combinations of Normal/Fast and the two independent experimental flags,
checks absence of experimental definitions in the default build, and
exercises the opted-in behavior. Integration is not qualification or
activation: retain the default at 0 until the feature is separately
qualified and accepted. Once adopted, remove obsolete alternatives when
they no longer serve an experimental or compatibility purpose.

The second flag, `INOX_EXPERIMENTAL_CACTUS_STACKS=1`, enables the
first [scoped control-stack extension](research/inox-logical-control.md#first-native-scoped-capacity-experiment-2026-12-26).
For example, `6000 { 500 descend } control-stack.with` temporarily reserves
control-stack capacity without relocating the parent's Cells. This is
a synchronous experiment, not yet support for suspended cactus branches
or segmented data stacks. The default remains 0.


### Feature introspection and conditional Inox compilation

The native CLI `--features` and Inox share one explicit catalogue of
the supported experimental build flags. The flag values are read-only
properties of the compiled engine. No extra experimental switch is
needed for this common infrastructure.

- `feature.flags ( -- stack )`: a fresh snapshot of named boolean Cells.
- `feature.state ( name -- boolean|void )`: false means known but off,
  void means unknown.
- `feature? ( name -- boolean )`: true only if known and enabled.
  Names may be tags or text. The TypeScript reference recognizes the
  native experiment names with both values off.

For example, to select an implementation when compiling a verb:

```forth
to work
  {| /experimental.cactus-stacks feature? |}
  compile-if
    2000 { calculate } control-stack.with
  compile-else
    calculate
  compile-end
.
```

Here `calculate` is an existing verb. The condition is evaluated
immediately, and only the selected source is compiled. The three
immediate words `compile-if`, `compile-else` (optional) and `compile-end`
also work at source top level, where a condition can select entire
definitions. Conditions can nest and are independent of definition
boundaries. Skipped source must remain tokenizable; literal strings
and comments do not count as conditional delimiters. Use the actual
delimiter words, not aliases or computed invocations, in skipped
source. An unmatched delimiter or unterminated conditional is a
compilation error. There is no runtime branch introduced by these
directives.

When adding a C++ feature flag, register its public name and effective
value in the shared catalogue in `lib/inox.ts`; the C++ preprocessor
does not enumerate arbitrary macros. Test the reference source
selection with `npm run test:feature-introspection` and the eight
native combinations with `npm run test:native-experimental-features`.

### Experimental definition construction (Cactus flag)

With `INOX_EXPERIMENTAL_CACTUS_STACKS=1`, `inline` is immediate.
Inside a definition it marks the definition under construction; after
a definition it retains its previous meaning. For example:

```forth
to square inline dup * .
```

The immediate verb `recurse` compiles a direct call to the definition
under construction, including during redefinition. An ordinary call
by the same name still refers to its previous definition if one exists.
Both calls are early-bound; later redefinitions do not retarget them.

```forth
to factorial
  if: dup 1 <= then: { drop 1 } else: { dup 1 - recurse * };
.
```

Nested blocks and user-defined immediate helpers contribute to the
containing definition's pending properties and fixups. These are resolved
at definition completion; no extra runtime instruction is emitted for
`inline` itself. This first increment is definition-local, not yet the
general nested semantic context mechanism. Without the existing cactus
flag, `inline` retains its former behavior and `recurse` is absent.
A true top-level `recurse` is an error; native CLI `-e` may implicitly
wrap a source expression in a definition, where it instead denotes
that definition.

Qualification: `node scripts/test-construction-context.js <native-exe> 1`
(flag enabled), or pass 0 for the ordinary engine. Included in the
existing native feature matrix; no additional feature flag.

All four existing public definition markers, `inline`, `immediate`,
`operator` and `hidden`, now share the same construction-marking
operation under the Cactus flag. For example, `to macro immediate
42 literal .` or `to plus2 operator + .`. The suffix form remains
available. `hidden` still marks only metadata; hiding from lookup
is not implemented. The internal no-inline flag is not yet a public
directive. Existing `immediate!` remains an ordinary deferred
operation, explicitly invoking the immediate word when run.

### Explicit branch construction (Cactus flag)

The experimental compiler supplies two operations for forward relative
branches: `compile.branch ( branch-tag -- origin )` and
`compile.resolve ( origin -- )` (target is the current code position).
The branch kinds are `/branch.unless` and `/branch.jump`. The library
implements the following immediate words in Inox itself:

```forth
to branch-if /branch.unless compile.branch . immediate
to branch-else /branch.jump compile.branch swap compile.resolve . immediate
to branch-end compile.resolve . immediate
```

For example:

```forth
to factorial
  dup 1 <= branch-if
    drop 1
  branch-else
    dup 1 - recurse *
  branch-end
.
```

These are explicit flat control forms, not automatic rewrites of
`if-else` and not new parser syntax. They share the containing
activation (including return, local and on-return semantics).
Ordinary block forms remain available. Compile-time origins are
indices into the growable code buffer; unresolved branches are
tracked, and crossing a literal-block boundary or leaving an origin
unresolved is rejected. Each emitted branch is one primitive Cell
whose value is the displacement from the following instruction.

The focused suite is `node scripts/test-branch-construction.js <native-exe> 1`
(or 0 with cactus disabled). The native matrix also accepts optional
profile, path flag and cactus flag arguments for bounded qualification,
e.g. `node scripts/test-native-experimental-features.js fast 1 1`;
the default remains the full matrix.

### Explicit backward branches and counted loops (Cactus flag)

`compile.mark (-- destination)` records the current code position,
without emitting code. `compile.back (destination branch-tag --)`
consumes that mark and emits a negative relative branch. Origins and
destinations share the same pending construction stack and must be
resolved within their containing block/definition.

```forth
to branch-begin immediate compile.mark .
to branch-again immediate /branch.jump compile.back .
to branch-until immediate /branch.unless compile.back .
to branch-while immediate /branch.unless compile.branch swap .
to branch-repeat immediate /branch.jump compile.back compile.resolve .
to branch-next immediate /branch.next compile.back .
```

`branch-next` explicitly selects a fused decrement and conditional
backward branch. Its runtime contract is a positive integer at TOS,
decremented in place; it branches unless the result is zero. For
zero-trip behavior, guard the entry explicitly. For example:

```forth
to count-work
  0 swap
  dup 0 > branch-if
    branch-begin
      swap 1 + swap
    branch-next
  branch-end
  drop
.
```

No compiler pattern recognition, extra control frame or run-loop
change. The focused suite is
`node scripts/test-loop-construction.js <native-exe> 1` (0 if off).
See [measured results](experiments/loop-construction-20261226/README.md).

### Local work and experiment retirement (Principal clarification)

Integration and publication are choices, not obligations for every
attempt. Distinguish four levels of work:

| Level | Location | Meaning |
| --- | --- | --- |
| Local exploration | Uncommitted edits, scratch files or a disposable workspace | May be intentionally ephemeral; not automatically staged or published. |
| Local versioned work | Local Git commits, optionally a local branch | Recoverable local history; no automatic push. |
| Shared experiment | Canonical master, behind an independent disabled-by-default flag when it affects the runtime | Reproducible, shared unfinished work; not an adopted language feature. |
| Adopted feature | Canonical master, nominal implementation | Qualified and accepted; remove temporary alternatives when no longer needed. |

A local workspace may also contain deliberately untracked inputs or
generated files. Use an outside-repository scratch directory or local
Git exclusions (`.git/info/exclude`) as appropriate; exclusions do not
hide edits to already tracked files. A separate local branch or worktree
is an option, not a requirement. Never automatically stage, commit, push,
or discard deliberately local work. Durable project knowledge and
publishable results still follow the existing scoped Corpus and WIP
handoff rules; private work is not automatically public.

A temporary experimental flag belongs to its existing cognitive packet
(for path continuations, Inox #42). Record its purpose, activation and
exit criteria, and last useful reference. Review it at meaningful
milestones and packet closure, without adding a separate flag registry.
A flag is not an entitlement to remain indefinitely in the active source:

- **Adopt:** after qualification and acceptance, remove the temporary flag
  and superseded implementation, retaining useful tests.
- **Park:** preserve the last useful Git revision and the reason,
  evidence and resumption condition in the owning packet; remove the
  inactive implementation, registration, flag, and obsolete build/test
  wiring from current master. Resume by reconciling the recorded source
  with current master, not by rolling production back.
- **Abandon:** remove the abandoned implementation and temporary wiring
  by an ordinary forward commit, record the reason, and retain useful
  negative results. Git history already preserves published revisions.
  Do not rewrite shared history just to clean the current source.
- **Continue:** keep only genuinely active experiments in the source;
  an enduring supported build option is a separate explicit decision.

Before retiring an experiment, inspect unique local work and dependencies,
preserve intended evidence, and test the remaining default and relevant
experimental configurations. Remove generated projections by regenerating
them from source. Never erase local-only work merely because its flag or
packet is retired. The historical Git reference is a recovery aid, not
another active development branch.

This applies the existing [Super Agile flag lifecycle and WIP
policy](https://github.com/JeanHuguesRobert/cogentia/blob/main/instructions/AGENTS.policy-engineering.md#super-agile--forward-only-development-live-reality-tests).

## Two versions / two audiences (scripting vs system programming)

Per the explicit design idea:

> my idea is that the "scripting" version should be fairly "obvious" for coding Agents ; whereas the "system programming" cannot be obvious because it manipulate more complex and much less usual concepts ; hence the two versions

- **Scripting (default, the obvious one for Agents)**: `cli-stdlib.nox` (loaded automatically). Old-school rich stdlib + decent modern script update ergonomics + the `js.*` bridge (js.require / js.eval / js.get+js.call etc.). The fact that it runs on a real JS VM is treated as an advantage for easy extension to specific needs. Agents write natural `.nox` here. See `research/js-interop-api-for-scripting-layer.md` + `examples/js-bridge-demo.nox`.
- **System programming (opt-in, intentionally non-obvious)**: `INOX_WITH_L9=1` loads `l9.nox` (the dynamic objects/actors layer from L8), with tested local concurrency and host integration on supported profiles. Continuations-as-input, cognitive packets, artifact retention/cache, judgment-based obsolescence, distributed fork/join and native Reactive Sets are the broader direction, with varying degrees of experimental implementation. It cannot be "obvious" because those are the complex and unusual concepts the substrate must manipulate.

The split keeps agent logic obvious while the full power (and complexity) is available when needed. This is the practical path while the l9 layer stabilizes, and aligns with the larger goal of moving the corpus out of JavaScript and into Inox-native `.nox` (see Inox#17).

---

## Remote serve (proto interpreter)

`bin/inox-serve.js` exposes a minimal HTTP adapter so weak nodes can subcontract execution:

- `GET /health` — liveness
- `POST /run` — run a `.nox` file or inline source
- `POST /retrieval/batch` — Cogentia retrieval fulfiller (Supabase pgvector + OpenAI query embed)

```bash
INOX_SERVE_TOKEN=secret SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... OPENAI_API_KEY=... npm run serve
npm run test:serve
npm run test:retrieval
```

Operational detail: [`research/inox-remote-serve.md`](research/inox-remote-serve.md). Cogentia integration tracked in [cogentia#42](https://github.com/JeanHuguesRobert/cogentia/issues/42).

---

## Implementation roadmap

The [AbstractInox contract](research/abstract-inox-contract.md) is the common semantic reference, not a universal ABI. Runtime-specific representations and optimizations are welcome where the observable contract is preserved.

| Direction | Next work |
|---|---|
| TypeScript / C++ / JavascriptInox | Continue convergence and common conformance tests; resolve identified defects before optimizing. [#42](https://github.com/JeanHuguesRobert/Inox/issues/42), [#41](https://github.com/JeanHuguesRobert/Inox/issues/41), [#34](https://github.com/JeanHuguesRobert/Inox/issues/34), [#33](https://github.com/JeanHuguesRobert/Inox/issues/33). |
| Erlang / BEAM (exploratory) | Principal's proposal, 22 December: implement the Inox execution loop in Erlang, comparing portable binary Cells and native BEAM representations. Evaluate reuse of the same implementation on AtomVM. No implementation or measured compatibility yet. |
| WebAssembly | Executable seven-operation Wasm kernel measured in V8; full VM port and browser qualification remain open. [Research evidence](research/inox-fast-materializations.md). |
| Inox Micro / ESP32 | Continue portable image and native core work; evaluate appropriate substrates rather than requiring a single implementation strategy. [#27](https://github.com/JeanHuguesRobert/Inox/issues/27), [#30](https://github.com/JeanHuguesRobert/Inox/issues/30). |
| Reactive Sets | Implement and qualify the bounded native seed. [#40](https://github.com/JeanHuguesRobert/Inox/issues/40). |

Structural flexibility is a feature of Inox: its dialects, abstract semantics, physical Cell representations and execution substrates are distinct dimensions. The portable binary representation is useful for images and exchange; native representations may exploit host capabilities. This direction extends the existing [materialization contract](research/abstract-inox-contract.md) and [image lifecycle architecture](research/inox-images-lineages-and-hibernation.md), not a change of language semantics.

The goal is not to replace every existing language. The goal is to give the *Fractanet* a runtime that travels comfortably across these layers, with the same semantics and the same traceability everywhere.

---

## Specification

The complete language specification — overview, control structures, named values, dialects, actors, examples, design notes, the *grand plan* — lives in [`research/inox-spec.md`](research/inox-spec.md). It is the language-design reference; this README is the corpus-facing entry.

---

## Origin

I started Inox in June 2021, asking a single question: *how do autonomous agents coordinate without a capturable centre?* I have asked the same question at six scales — language (this repo), network ([Patent US7606221B2](https://patents.google.com/patent/US7606221B2/en)), territory ([VIGILIA](https://github.com/JeanHuguesRobert/barons-Mariani/blob/main/research/vigilia.md)), individual ([Cogentia](https://github.com/JeanHuguesRobert/cogentia)), governance ([DHITL](https://github.com/JeanHuguesRobert/marenostrum/blob/main/research/DHITL.md)), and energy ([EPN](https://github.com/JeanHuguesRobert/FractaVolta/blob/main/research/UNCONSCIOUS_GRID.md)).

Inox is the language-level answer.

The *grand plan* remains, as it was in 2021, an AI-driven distributed system — a computerised living organism that evolves according to the law of evolution. We are not there yet. We are also not far.

Yours,

Jean Hugues Noël Robert, baron Mariani — *Virteal*

---

*License: MIT (code) · CC BY-SA 4.0 (text).*
*Author: Jean Hugues Noël Robert, baron Mariani — Institut Mariani / C.O.R.S.I.C.A., 1 cours Paoli, F-20250 Corte, Corsica — jhr@baronsmariani.org*

### Server shutdown regression (2026-09-10)

Intentional closure of the session and sidecar pools stops worker replacement,
settles queued requests with a pool-closed error, and rejects later requests.
Previously, worker exit handlers unconditionally respawned after SIGTERM,
leaving test servers alive after successful assertions. Keep shutdown distinct
from crash recovery: delayed replacement callbacks must also check pool state.

Run `npm run build`, `npm run test:shutdown`, and `npm run test:session`;
the session test now requires the server to close successfully within five
seconds and bounds cleanup if that assertion fails.
