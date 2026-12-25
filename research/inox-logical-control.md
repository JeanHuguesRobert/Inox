---
title: "Inox logical data and search control"
author: GPT-6.2 under Jean Hugues Noël Robert's direction
affiliation: unknown
date: 2026-12-25
last_modified_at: 2026-12-25
license: unknown
language: en
status: working-paper
document_role: source
document_kind: experimental-report
visibility: public
lifecycle_state: working
update_policy: UP-DEFAULT-REVIEWED
canonical_url: https://github.com/JeanHuguesRobert/Inox/blob/master/research/inox-logical-control.md
provenance:
  origin_type: repository
  origin_repository: JeanHuguesRobert/Inox
  origin_ref: 06be264a9af26477d07ee25ca16dbeaa9ea26dd6
  origin_date: 2026-12-25
  derived_from: []
review:
  status: unreviewed
  reviewed_by: []
---

# Inox logical data and search control

Working implementation, 2026-12-25. GPT-6.2 under Jean Hugues Noël Robert's direction.

The objective is not compatibility with Prolog's syntax or its virtual machine.
Logical data, unification and non-deterministic control are independent and
composable Inox mechanisms. Horn-clause resolution is one application.

## Three opt-in layers

| Source | Responsibility |
| --- | --- |
| [search.nox](../lib/search.nox) | Scoped choice, continuation and failure; user-supplied rollback. No knowledge of logical variables. |
| [logic.nox](../lib/logic.nox) | Logical ranges, dereferencing, structural unification, reversible bindings, freshening. No dependency on search. |
| [prolog.nox](../lib/prolog.nox) | SLD resolution of Horn clauses, built on both libraries. |

The VM gains a logical Range subtype, not another fundamental Cell type.
Its four Cells are subtype, explicit bound flag, reserved field, and a full
owned binding Cell. A free Range has identity; zero and void are legal bound
values. Linking two free variables shares their future determination.
Dereference follows links without path compression, preserving reversible
history. The physical data and control stack registers and the dispatch loop
are unchanged.

## Search as an Inox control structure

```inox
choose: $alternatives do: {
  >candidate
  $candidate 2 > search.require
  $candidate out
};
```

A choice enumerates alternatives in source order. The block is its explicit
success continuation. The innermost active choice handles `search.fail`;
`search.require` fails if its boolean is false. A completed branch also
advances to the next alternative. Nested choices enumerate the Cartesian
product, with early failure pruning paths. Ordinary exceptions propagate. The existing `break` stops the active
choice; a nonlocal `long-jump` can leave it. Both run the same undo continuation.

To make effects reversible, supply a journal and the operation that restores
its prior checkpoint:

```inox
logic.var >x
stack.new >trail
choose: $alternatives using: $trail undo: { logic.rewind } do: {
  >candidate
  $x $candidate $trail logic.unify search.require
  $x logic.deref out
};
```

The checkpoint is the journal length before that branch. The undo block
consumes checkpoint and journal; the continuation consumes the selected
alternative. Normal return, logical failure and ordinary exceptions invoke
rollback through existing on-return continuations. The ordinary VM exception
guard removes additional data-stack Cells on failure. This does not resurrect
pre-existing operands consumed or overwritten by user code, nor automatically
undo arbitrary mutations, I/O or external effects. Continuations must balance
their data-stack effects on normal return. A custom undo block may implement
a different reversible-effect protocol; no logical variable is required.

This is scoped, continuation-passing search, not capture of an arbitrary
future or a suspended first-class multi-shot continuation. It does not need
a new interpreter dispatch instruction. The choice index, return address,
journal checkpoint and cleanup continuation live on the existing control
stack. Alternatives remain in their collection and are fetched one at a time.

## Logical data without search

`logic.var` creates a free Range. `logic.deref` resolves any alias chain.
`logic.unify` consumes two terms and a trail, returning a boolean. It
compares ordinary scalar values and finite acyclic stacks structurally,
including empty stacks and all positions. Repeated occurrences of the same
Range share a binding. On failure it rewinds all bindings made by that
attempt. `logic.rewind` consumes a checkpoint and trail. The initial
implementation rejects structural cycles by an occurs check; general cyclic
objects and structural unification of non-stack containers are not supported.
Clause templates use free variables and are freshened for each activation.

The low-level `range.logic-bind` does not enforce the structural occurs check
or record a trail. It rejects rebinding and direct or alias cycles.
Use `logic.unify` for reversible, structural operations.

## Locality and the return trampoline

Each successful binding appends the Range reference to the trail. The trail
owns these references until rollback. Before undo, `stack.reserve` reserves
unused backing capacity without changing its logical length. Then
`logic.rewind` adopts that collection with `stack.enter`, consuming its
entries directly in reverse order with `range.logic-unbind`. The usual
return trampoline restores the original data stack and publishes the
shortened collection. No copied trail or third physical actor stack is needed.
See [A collection as an execution stack](inox-stack-trampoline.md).

## Horn clauses

The optional interpreter represents a compound as a nonempty stack whose
first element is the functor and whose subsequent elements are arguments.
Goal sequences are persistent pairs with zero as their terminator. A clause
is a pair of head and body. A database is a stack of clauses in source order.
The interpreter freshens a clause on each attempt and invokes the same
generic choice operation. Equality, true, fail and conjunction are built in.
No external syntax parser, cut, negation, arithmetic predicate evaluator or
ISO Prolog compatibility layer is part of this implementation.

## Run

From the repository root:

```sh
npm run build
node bin/inox.js -e "$(cat lib/search.nox lib/logic.nox examples/logic-search.nox)"
npm run test:prolog
```

The example prints `1,3 2,2 3,1 |3|free`. The libraries are ordinary source
fragments, assembled before compilation; the existing nested `eval`
primitive is not a module loader. The test runner also accepts
`--mode 0`, `--mode 1`, `--fast`, and `--native /path/to/compiled/inox`.

## First qualification and performance

Final conformance: 20/20 cases in each of JS minimal Normal, JS L9
Normal, JS minimal Fast, generated C++ Normal and generated C++ Fast
(Linux ARM64, GCC -O2), for 100/100 checks. The stack-context suite
passed all 81 checks across JS and both native profiles, including the
new refusal to reserve an active borrowed stack. Value equality and
UTF-8 passed 56/56; target generation passed. Native L9, Windows and
other target engines were not requalified for this feature.

The matched native Fast campaign uses the existing
[stack-trampoline benchmark fixture](../experiments/stack-trampoline-20261224/benchmark-probe.cpp.inc)
plus a [Range creation/destruction cycle](../experiments/logical-control-20261225/range-cycle.cpp.inc).
Both are inserted immediately inside the generated native CLI entry, then
compiled with GCC `-std=c++17 -O3 -DINOX_FAST`. Run each executable from the
repository root with minimal bootstrap and `taskset -c 1`, for
`mips-4096`, `collection-cycle` and `range-cycle` in ABBA process order.
The baseline is master commit `06be264`. Each process yields five measured
samples after warmup. [Raw samples and manifest](../experiments/logical-control-20261225/performance.json)
preserve both the initial and final runs, including CPU and wall rates.
The arithmetic counts and collection cycle are the same as the prior
stack-trampoline experiment; the Range cycle constructs and drops
1,000,000 unbound slice Ranges per sample.

| Fast CPU median throughput | Baseline | Final | Delta |
| --- | ---: | ---: | ---: |
| Arithmetic (MIPS) | 235.4895 | 235.3925 | -0.041% |
| Stack push/pop (Mcycles/s) | 87.6539 | 87.5581 | -0.109% |
| Unbound slice Range cycle (Mcycles/s) | 33.0940 | 33.4280 | +1.009% |

The initial Range cycle had a -0.987% median difference. The final
destructor first tests whether the binding payload is nonzero; on the
usual unbound slice path it no longer reads the subtype or redundantly
clears a zero value. No measurable material regression is established by
these three final workloads. This is not a measurement of every Range
operation or of the performance of the new logical search algorithm.

## Continuation-driven paths (follow-up experiment)

The Principal clarified that a Range describes a path whose endpoint may
be bound or free, and identified the hard-coded run-time path traversal
as a barrier to backtracking. The
[2026-12-25 continuation-driven path experiment](../experiments/path-continuations-20261225/README.md)
demonstrates terminal continuation capture, replay, and recovery after a
failed alternative without changing the runner. Its tested candidate
is retained as a patch pending a decision on the measured isolated
path-traversal overhead; it is not the active Range implementation.
