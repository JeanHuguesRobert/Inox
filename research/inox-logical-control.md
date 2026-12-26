---
title: "Inox logical data and search control"
author: GPT-6.2 under Jean Hugues Noël Robert's direction
affiliation: unknown
date: 2026-12-25
last_modified_at: 2026-12-26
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

The first implementation below is preserved as a tested semantic reference.
The subsequent [location-based design decision](#location-based-unification-design-decision-2026-12-25)
supersedes its dedicated logical-variable representation as the design target,
not as an already implemented runtime change.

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

## Location-based unification (design decision, 2026-12-25)

The Principal confirmed that a Range is a generalized pointer to a
location (or set of locations), that a path may end at a determined or
free location, and that the ordinary symbol `free` is the sentinel for
freedom. See the [language specification](inox-spec.md#ranges-as-references-to-possibly-free-locations).
The design direction is to derive logical variables from ordinary Inox
storage and Ranges rather than create special variable objects.

### Representation and invariants

A Cell holding `type_tag`, its existing name, and `tag_free` as value
is free in a logical context. The existing `tag_free` symbol in
`lib/inox.ts` can be reused; its current use in memory inspection does
not change. Test the type and value, not the name. `void`, zero and false
are valid determinate contents. The sentinel carries no variable identity.

A location designator resolves to a writable Cell with a valid lifetime.
A direct designator is the simplest Range; a composed one can traverse
ordinary data structures. Distinguish three states: missing/unresolvable
location, existing free location, and existing determined location.
Resolution is not itself binding. If a location contains a logical
reference to another location, follow it, without implicit path
compression or unjournaled mutations. Comparing two references for
unification uses terminal location identity, not Range allocation
identity or equality of the sentinel.

For example, consider an ordinary compound with distinct slots X and Y:

```text
before:       X = free       Y = free
unify X,Y:    X = Range(Y)   Y = free
unify X,42:   X = Range(Y)   Y = 42
undo last:    X = Range(Y)   Y = free
undo first:   X = free       Y = free
```

This is schematic, not new Inox syntax. A repeated variable occurrence
is another reference to the same location, not a second copy of the
sentinel. Linking two paths already resolving to the same location is a
successful no-op. Two distinct free locations can be linked in either
direction provided ownership, lifetime and cycle invariants hold.

The current reference-counted area protocol expects a reference value
to designate the beginning of an allocated area. A direct reference to
an interior Cell cannot be passed to that protocol unchanged. An owning
root plus a selector is one candidate for movable storage; a direct
address is a candidate where the storage is stable and its lifetime
protected. Neither encoding is decided yet. A journal entry must
identify the location actually written, even if a path would later
resolve differently. Pinning an area alone does not prevent relocation,
reuse of a stack slot or a reference-count cycle when a stored Range
refers back to its own enclosing area. Intra-frame references, references
that escape a frame, and the lifetime of alias chains require explicit
qualification. Do not solve this by adding a permanent indirection to
either ordinary execution stack.

### Impact on the existing implementation

| Existing code | Target |
| --- | --- |
| `range_type_logic`, four-Cell Range with explicit bound flag | Remove the dedicated variable storage and bound flag after migration; freedom is in the designated ordinary Cell. Retain the general Range machinery. |
| `range.logic-new` / `logic.var` | Make a free location and return its designator when a standalone variable is needed. A slot in an existing compound or activation needs no separate variable allocation. Keep the compatibility verb initially. |
| `range.logic?` / `range.logic-free?` | Separate reference classification from endpoint freedom. A bound Range and a free endpoint are independent notions. |
| `range.logic-value` | Replace the native alias-traversal loop with shared location resolution; expose value reading separately from preserving the location. |
| `range.logic-bind` / `range.logic-unbind` | Generic reversible write through a resolved Range, with name preservation, alias ownership and sentinel restoration. |
| `logic.occurs?` | Compare resolved location identities and traverse compound members as locations. Do not mistake different free Cells for one variable. Preserve the existing finite-term occurs-check policy. |
| `logic.unify-inner` | Unify terminal locations and determinate values. Inspect freedom before ordinary scalar equality; descend into members by location, not just `stack.fetch` copies. |
| `logic.rewind` | Retain checkpoints, reverse-order undo and trail adoption. Journal the written endpoint designators, not special logical objects; restore `free` and release any link. |
| `logic.fresh` | Materialize fresh ordinary activation slots initialized to `free`; remap repeated template references to the same new slot. The existing old/new mapping is a semantic reference, not a requirement for linear lookup or one allocation per variable. |
| `prolog.term0/1/2` and clause representation | Keep ordinary stacks/pairs initially. A raw free sentinel in a copied term cannot identify a named variable; constructors/templates must preserve location identity. |
| `prolog.solve` | Keep clause enumeration, conjunction, equality, success and failure semantics initially. Pass location-preserving operands to the new unifier and freshen the activation accordingly. |
| `search.nox` | Preserve generic choice, failure and rollback; independent of how freedom is represented. Later, evaluate replacing explicit goal-spine concatenation with ordinary composed continuations, without requiring this for the data migration. |

The old four-Cell variable allocation currently has two additional
allocator-header Cells (48 nominal bytes); representing a free variable
in an already existing member Cell needs zero additional allocation.
A standalone escaping variable still needs durable storage, and a
reference link may have a representation cost. No overall speedup is
claimed before measuring.

### Migration and qualification

1. Establish an opt-in general singleton location reference and the
   sentinel operations. Start with ordinary fixed storage; qualify
   ownership, preservation of names, missing vs free, and the existing
   semantics of `void` and numeric zero. Do not modify the runner.
2. Add the programmable path resolver and direct-path specialization;
   reuse the prior continuation experiment, not its measured-overhead
   candidate as an unconditional replacement of ordinary method dispatch.
   Test stable and relocatable storage separately.
3. Port the generic unifier and trail, keeping the previous version as
   a semantic oracle. Validate distinct free locations, two different
   paths to one location, links, occurs check, atomic failure, nested
   rollback and location survival across relocation.
4. Port clause freshening and the existing Horn-clause application.
   Test repeated variables in a head and body, independence of separate
   invocations, recursive answers and failure rollback. Only then remove
   obsolete special-variable primitives and storage.
5. Explore choice frames and shared path suffixes; retain the present
   search library until equivalent semantics are qualified. General
   multi-shot capture and conditional trailing are subsequent
   optimizations, not prerequisites for the sentinel design.

Use the current regression suites in JS and generated native C++,
Normal and Fast. Measure allocation counts, memory traffic, isolated
resolution/unification, and complete searches under matched conditions;
require non-regression for unaffected ordinary operations and explicit
Principal decision on any deliberate performance trade-off.

**Status:** design direction confirmed by the Principal; implementation
migration not yet performed. The current qualified InoxProlog remains
unchanged.

## Dialects and logical notation (2026-12-25)

The Principal recalls the original, partly implemented notion of an Inox
dialect in the discussion of readable logical control structures. Preserve
the distinction between Horn clauses, their operational execution, and
their surface notation. Prolog's conjunction, disjunction, committed
if-then-else and repetition can benefit from syntactic sugar without
altering their semantics. Do not equate committed logical choice with
ordinary Boolean branching or with unrestricted disjunction.

This connects directly to existing Inox infrastructure:
`lib/inox.ts` has per-dialect token aliases, rescanning, style-dependent
comment and definition delimiters, and the `dialect!`, `alias`,
`dialect-alias` and `import-dialect` verbs. Its historical `prolog` style
already selects percent comments, `clause` and dot delimiters, and
aliases `write` to `out`; the tokenizer contains an explicit TODO for
Horn clauses. The style-selection hook for Prolog dates back at least
to commit [e68aa8b](https://github.com/JeanHuguesRobert/Inox/commit/e68aa8b)
(2021-06-28). This is evidence of a design intention, not a complete
Prolog grammar or logical execution mechanism.

A possible direction is to express readable logical notation through
the general dialect and compiler facilities, sharing the executable
representations, Range machinery, unifier and control stack with
ordinary Inox. A dialect is not necessarily a separate interpreter.
Simple aliases alone cannot implement structural rewriting or the
semantics of logical control. Evaluate the original dialect design
before introducing any new compiler hook; the exact notation and
scope of that extension are not yet decided. This does not revive
the previously rejected requirement for a standard Prolog parser.

See [Dialects and Aliases in the specification](inox-spec.md#dialects)
and [the abstract Inox contract](abstract-inox-contract.md).

## Stack forks and scoped descendant Tasks (2026-12-25)

The Principal proposes a tree of physically contiguous stack segments.
A child segment links to an exact fork anchor in its parent's stack.
Ordinary physical address arithmetic, direct TOS/CSP registers, and
ordinary push/pop/call/return must remain unchanged. Named searches
(locals, sentinels, dynamic contexts) may traverse the link at a segment
boundary; do not generalize every predecessor operation into a logical
stack traversal. A fork can be represented at a known segment boundary,
allowing an ordinary linear inner search loop. This is a candidate
representation, not a decision to add a test to every stack operation.

The parent must not pop past a live fork anchor or invalidate the
shared prefix. In particular, the Principal proposes a kind of Task
whose children inherit the parent's execution context through stack
forks, with the strong rule that the parent cannot return from its
owning activation while any such child remains active. A suspended or
finalizing child is still active for this purpose. Ordinary returns
within the parent activation are not the destruction of that activation.
This rule is transitive over descendants. Retaining an allocation alone
is insufficient: the relevant Cells must remain live and stable.

The existing L8 Task-local binding chain (`var`, `get`, `set`,
`binding`) is a historical precedent for inherited context. Its
`lib/l8.js` explicitly documents the loss of inherited bindings when a
spawned child outlives its parent. L9 currently supports independently
spawned Tasks and transfers live descendants to a grandparent at
completion; its managed generators have a more restricted lifetime.
The proposed stack-dependent Task is a distinct, scoped form, not a
silent change to those existing contracts.

A candidate implementation uses a fork-boundary return trampoline to
join dependent children before the owning activation can be discarded,
without inserting a test on every ordinary return. Exceptional and
nonlocal exits must also preserve the anchor until dependent children
have completed their unwind and released it. Whether to wait normally,
cancel and join on exceptional exit, or expose another policy is not yet
decided. A cancellation request alone is not completion. Do not
implicitly grant cross-branch exception-handler visibility merely
because named data lookup can traverse a fork. Keep the physical
topology, lookup policy, mutation semantics, scheduling, and ownership
distinct.

Qualify anchor lifetime, nested and multiple forks, address stability,
normal and exceptional completion, and non-regression of ordinary
stack operations in both native and JS runtimes before adoption.
No runtime implementation is implied by this design note.

### Scoped stack capacity

The Principal identifies another use of the same stack-fork mechanism:
a verb can reserve a larger temporary stack segment for its activation
and return that capacity when the activation returns. Treat this as a
linear extension (a fork with no independently executing sibling).
The original segment and its live Cell addresses remain stable. A
boundary return continuation restores the original stack registers and
releases the temporary segment when no dependent branch or reference
still requires it. Nonlocal exits must honor the same lifetime rule.

This differs from the current `reserve_actor_stack` implementation,
which relocates live Cells and rebases selected VM addresses, then
releases the original allocation. A scoped reservation can avoid that
relocation and avoid retaining peak capacity for the entire actor's
lifetime. No change to ordinary physical stack arithmetic is required.

Start with the control stack. A corresponding data-stack extension
requires an explicit contract for operands, returned values, and
references crossing the segment boundary; ordinary relative addressing
must remain valid within a segment. Allocation/reuse policy and exact
verb syntax are open design questions. Measure the boundary cost and
unaffected execution before choosing a runtime representation.

#### First native scoped capacity experiment (2026-12-26)

Owner [Inox #42](https://github.com/JeanHuguesRobert/Inox/issues/42).
C++ only, independent opt-in `INOX_EXPERIMENTAL_CACTUS_STACKS=1`.
The first primitive is `control-stack.with (spare block -- ...)`.
This is an experimental interface, not a change to the nominal
`reserve-control-stack` contract. If sufficient capacity exists, run the
block in the current segment; otherwise allocate a segment with the
requested spare plus sixteen Cells (minimum 256). The temporary
prototype bounds the request at 1,048,576 Cells.

The root remains owned by the actor slot. A host-side descriptor links
the segment to its parent, with saved base, limit, CSP and return IP.
The active registers directly address the current contiguous segment.
The on-return trampoline releases the new segment and restores the
parent. Nested extensions, reference ownership, dynamic lookup of
inherited and shadowing locals, return, break, long-jump, raise and
LIFO finalizers are tested. Data-stack relocation also rebases guard
addresses in the parent segments. Ordinary push/pop/call/return/run
and the ordinary local lookup implementations are unchanged.

Initially, a per-local-lookup test for an active segment regressed
ordinary local-loop throughput. The revised experiment selects the
six specialized local/it lookup primitives in the existing primitive
dispatch table on entry to the first extension, and restores the
ordinary entries on leaving the last one. No new dispatch indirection.
Each segmented lookup traverses contiguous physical segments, crossing
a link only at a boundary. This is specific to lookup, not a general
replacement for stack address arithmetic.

**Scope and next step:** the first prototype is synchronous within
one actor/L9Task. It refuses actor switching, halting, clearing the
control stack or borrowing the data stack while a real temporary
segment is active. It also refuses unscoped control-stack relocation
if a temporary segment runs out of reserved space; use a nested
explicit scope. Ordinary reservation remains unchanged outside the
scope. Raw stack arithmetic and `control-depth` describe the active
physical segment, not a flattened virtual stack. Suspension, actor
ownership of segment chains, coroutine switching, segmented data
stacks, and general automatic control-stack growth remain open.
The prototype's global active descriptor is not a proposed permanent
scheduler representation. No new hot-path overflow check is added.

The eight native flag/mode configurations pass the targeted matrix,
including 21 cactus cases per opted-in configuration and direct
allocation-release/dispatch-table restoration probes. Both flags
together also exercise a method path inside a segment. Target
generation and the existing TypeScript relocation suite pass.
Matched Fast measurements and reproducible commands are in
[the experiment evidence](../experiments/cactus-stacks-20261226/README.md).
Default Normal and Fast preprocessed sources match the previous
revision except for the additional `--features` output line,
whitespace and generated assertion source locations in Normal.
Keep the flag off by default; further qualification,
especially suspension and interaction with the borrowed data-stack
protocol, is required before any adoption.

#### Resource anticipation at activation boundaries (2026-12-26)

The Principal observes that development should anticipate its resource
requirements, particularly unusually large ones: this is ordinary
complexity analysis, applicable to both memory and CPU. Do not equate
dynamic typing or dynamic binding with an inability to predict resource
needs. Preserve the fast ordinary path. Anticipation may use the
developer's knowledge of the algorithm and actual invocation arguments,
without imposing whole-program static analysis or a check per primitive.

Existing Inox early binding and retained previous definitions already
permit an opt-in reservation wrapper without a new VM instruction:

```forth
to work >n $n 2 * .
to work 2000 { work } control-stack.with .
21 work out
```

Tested in the native Fast cactus build: result 42. A wrapper around
non-tail recursion of depth 500 restores the original control-stack
base; an exception crossing the wrapper is caught outside and likewise
restores the original base. The original implementation can still be
called through a previously compiled alias. A parameter-dependent
reservation also works:

```forth
to descend >n
  if: ( $n > 0 ) then: { $n 1 - descend $n drop };
.
to descend
  dup 12 * 32 + { descend } control-stack.with
.
```

Tested for nonnegative depths 0, 100 and 500. The factor and margin
are illustrative reservations for this implementation, not a proven
bound or general recursion formula. A future defining modifier (e.g.
`2000 control-spare`) could synthesize such a wrapper around the
previous definition; this syntax has not been adopted or implemented.
Prefer the wrapper over a new mandatory test in call/defer/return.

Separate peak live control-stack Cells, data-stack Cells and dynamic
memory from cumulative CPU work and the maximum uninterrupted
cooperative work interval. Resource estimates can be functions of
input size or other runtime observations; a reservation, an estimate,
an observed consumption and an enforced budget are distinct things.
Peak live storage can be reused after return, whereas already executed
CPU work cannot. Sequential peaks usually compose by maximum (plus
retained live state), cumulative work by sum; recursive/concurrent
branches need their own lifetime and complexity accounting.

Existing mechanisms are complementary: native reference
`reserve-control-stack` / `reserve-data-stack`, scoped cactus
`control-stack.with`, native `now` and optional instrumented
`instructions` count, JavascriptInox instruction credits and slices,
and cooperative L9 scheduling. L9 `with-timeout` cannot preempt a
non-yielding computation. The proposed micro-runtime instruction
budget is a distinct contract, not already implemented in the
reference C++ dispatch. CPU estimates can inform admission, batching
and explicit cooperative checkpoints. Enforce a hard budget only
through an actual qualified metering or bounded execution mechanism;
an estimate or a declared complexity is not enforcement. Instruction
counts also do not bound the elapsed time of every native primitive
or external call.

Next design study: simple programmable resource declarations attached
to selected activations, the relationship to scoped reservations,
and when a CPU-intensive computation should explicitly yield or
divide its work. Keep metering optional where the execution contract
permits, and reuse existing budget/slice contracts where it does not.
No new flag, syntax, mandatory metadata or scheduler behavior is
introduced by this study.

#### Programmable definition construction and compilation semantics (2026-12-26)

Design study, not a language change. The Principal suggests generalizing
the deferred self-reference resolution mechanism to operations on the
definition under construction, in particular allowing modifiers such as
`inline` inside the definition as well as after its completion.

Current behavior verified in native Fast using the header flags of two
fresh verbs: postfix `. inline` marks the newly completed verb;
`inline` in the body compiles an ordinary runtime call to the modifier;
`{| inline |}` in the body runs the modifier at compile time but marks
the previously completed verb. The latter follows from
`primitive_inline` using `the_last_defined_verb`. `eval_is_compiling`
and `immediate_mode_level` already distinguish definition construction
and forced immediate evaluation. `immediate` and `inline` are different
header properties, and both setters are ordinary primitives today.

A candidate is an explicit construction context, holding the name,
pending header flags and, only when needed, unresolved references or
finalization actions. Finalization materializes its properties into the
existing definition header and resolves explicitly requested self-calls.
An explicit `recurse` would denote this definition, even when replacing
an earlier definition; the ordinary same-name reference still denotes
the existing definition if present, and `/name tag.run` stays late
bound. These are three distinct binding semantics. No runtime test
should be added to ordinary calls.

Distinguish a modifier's target (definition under construction versus
completed definition), the phase of its invocation (source interpretation,
compilation, ordinary execution), and its effect (emit code, set pending
properties, transform a definition, or register a fixup). A global
compilation-state test alone does not distinguish an explicit execution
of an ordinary helper from a direct compiler directive. Retain the
existing deliberate runtime use of defining words unless explicitly
migrated; test aliases such as `immediate!`, forced immediate regions,
nested blocks, quotation and redefinition before changing immediacy.
Do not assume that changing the immediacy flag of all existing modifiers
would be compatible with bootstrap.

Related designs:
- [ANS Forth rationale](https://forth-standard.org/standard/rationale):
  separate compilation and interpretation semantics and POSTPONE.
- [Gforth combined words](https://gforth.org/manual/Combined-words.html):
  independent behaviors, and pitfalls of state-smart words when quoted
  or postponed.
- [Gforth inline definitions](https://gforth.org/manual/1.0/Inline-Definitions.html):
  distinguish compile-time expansion from immediate macros.
- [muforth design notes](https://muforth.dev/readme/): compiler chains
  and colorForth's lexical selection of operations.
- [Factor parsing words](https://docs.factorcode.org/content/article-tour-parsing-words.html)
  and [macros](https://docs.factorcode.org/content/article-macros.html):
  explicit parser and code expansion interfaces.

Start with a small construction-context experiment (`inline`,
`recurse`), not a wholesale Forth compatibility layer. Consider the
generalization to scoped-resource wrappers and programmable finalizers
only after the phase/target distinction is qualified. Syntax, flag
representation and treatment of runtime modifiers remain open.

#### Optional lexical bindings as a construction-context use case (2026-12-26)

The Principal identifies optional lexical variable resolution as a
possible future use of programmable definition construction, conditional
on a genuine benefit. It is not a decision to replace dynamic scope or
introduce static typing. Keep the existing dynamic lookup semantics.

Perl is a useful comparison: [perlsub](https://perldoc.perl.org/perlsub)
and [perlfaq7](https://perldoc.perl.org/perlfaq7) distinguish lexical
`my` variables from dynamic temporary localization of package variables
with `local`. Verified on Fracta2 with Perl: a subroutine reading a
package variable initialized to 10 observes 20 under a caller's
`local` binding, but 10 under a caller's distinct lexical `my`
binding of 30. Verified in native Inox Fast: `to read-x $x .` called
from verbs establishing `10 >x` and `20 >x` observes 10 and 20
respectively. Inox currently searches the dynamic control chain.

Lexical resolution selects the declaration at compilation, not a
particular invocation's storage or a static value type. A construction
context could record lexical declarations, nesting and resolved uses.
When the exact physical offset relative to CSP is provable, a dedicated
access instruction can avoid a name search entirely. A stable offset
is not guaranteed by lexical scope alone: account for locals, calls,
blocks, inlining, nonlocal exits and active cactus segments. Do not
add a permanent frame register or stack indirection merely for this
optional experiment. Escaping closures and references to other
activations need a distinct lifetime/environment design; a compiler
generated unique tag alone cannot generally identify the correct
activation under recursion or reentry. The cactus dynamic parent
link is not automatically a lexical environment.

Study simple nonescaping locals within one activation first, only
after the construction-context experiment. Compare against ordinary
dynamic lookup and the separate guarded dynamic-cache idea, measuring
total entry/access/exit cost and memory. Preserve dynamic lookup for
implicit context, inherited task context and ordinary existing code.
No new flag, syntax, storage layout or lexical feature is adopted
by this note.

#### Nested construction contexts and dialect-level finalization (2026-12-26)

The Principal generalizes programmable definition construction in both
directions: nested subcontexts inside a definition, and enclosing
contexts (including a DSL/dialect) able to process completed definitions.
This is a candidate common mechanism for macros, compiler extensions
and optional optimization, not a decision to implement a separate
macro language or a mandatory multi-pass compiler.

The existing compiler already has a stack of nested parse contexts:
`parse_enter`, `parse_leave`, `push_parse_state`, `pop_parse_state`.
Each saved parse state currently occupies seven Cells. Nested blocks
record their start index in `parse_codes`; `eval_block_end` backpatches
the block length on closure. Reuse this organization where appropriate.
Distinguish syntactic contexts from programmable semantic contexts:
not every parenthesis needs a new semantic object, and an extension
may need a context spanning several syntactic forms. Current dialects
provide aliases and tokenizer style, not programmable finalizers.

A context can inherit rules from an enclosing context, accumulate
local knowledge and defer work until the relevant boundary. Resolve
locally when possible; explicitly transfer unresolved obligations to
the appropriate parent. Candidate operations are entry, emission,
registration of a fixup or finalization action, and closure. Let
user-defined Inox verbs participate rather than hardcoding each new
structure in the host compiler. Context lifetime, ordering of actions,
ownership and cancellation on parse error must be explicit.

A concrete use case is optimizing literal `if/if-else` blocks into
relative conditional and unconditional branches. The existing
`primitive_if_else` pops block addresses and a boolean and calls the
selected block; `primitive_goto` already applies a relative displacement
from the data stack (its historical comment says absolute).
A compiler-emitted branch could instead encode a relative displacement
in its instruction or inline operand, resolved at the closing boundary.
Preserve the dynamic block-based forms. Flatten only when equivalent:
local scopes, nonlocal returns, cleanup, dynamic control observations
and block identity/escaping behavior must be respected. Relative
targets support relocation of a whole sequence; code insertion or
deletion within it still requires relocation/fixup information.
The historical specification already anticipates compile-time
branching in its Named values section.

An enclosing dialect policy could transform or inspect a completed
definition, register it in a domain index, collect evidence, or attach
resource declarations. A module-like context could aggregate several
definitions and resolve explicitly deferred mutual references.
Distinguish a definition that is structurally complete but not yet
published from a definition whose direct address has already escaped.
Post-definition transformations must not silently change existing
early-bound callers; either finalize before publication, explicitly
produce a new version, or adopt a separately specified deferred
publication protocol. Dialect selection and the lifetime of a particular
DSL construction are separate concepts: a dialect may persist while
individual construction sessions close. Keep dialect-specific artifacts
out of ordinary VM execution.

Related designs worth learning from:
- [Racket syntax model](https://docs.racket-lang.org/reference/syntax-model.html):
  context-sensitive expansion, scopes and phases.
- [Racket module expansion](https://docs.racket-lang.org/reference/module.html):
  partial expansion and processing of definitions at enclosing scope.
- [Factor compilation units](https://docs.factorcode.org/content/article-compilation-units.html):
  nested units and grouped publication, with different visibility rules
  from Inox.
- [Factor macros](https://docs.factorcode.org/content/article-macros.html):
  compile-time transformations with runtime fallback where applicable.
- [Gforth macros](https://gforth.org/manual/Macros.html): programmable
  compilation semantics and deferred execution of those semantics.

The candidate mechanism can express macro-like transformations without
requiring source-text substitution or a general AST. Macro equivalence
in power depends on which compiler operations and binding information
are exposed; hygiene is not automatic. No claim of superiority over
general macro systems. Next experiment remains small: current/last
definition targeting for inline, explicit recurse, then one nested
branch fixup and one enclosing-context hook. Do not introduce mandatory
metadata, syntax, a new runtime branch or additional experimental flags
by this study.

#### Shared feature discovery and source conditionals (2026-12-26)

Before implementing the first programmable construction-context
experiment, the Principal requires discovery of the available
experimental build flags and their effective state from Inox itself,
so that conditional compilation extends beyond C++. Do not proliferate
flags for each related subexperiment. The construction-context work
will reuse `INOX_EXPERIMENTAL_CACTUS_STACKS`.

Implemented in the shared TypeScript/C++ compiler source: a single
catalogue used by native `--features` and the Inox verbs `feature.flags`,
`feature.state` and `feature?`. The reference TypeScript engine knows
both native flags but reports them off. Unknown is distinguishable
from known-disabled; snapshots do not change the compiled states.
Immediate `compile-if`, `compile-else` and `compile-end` select source
rather than execute a runtime branch. The condition can be any boolean
computed at compilation time. Nested conditionals work inside blocks
and across entire top-level definitions. Skipped tokens are not
compiled or executed; they must remain tokenizable and use literal
conditional delimiters. No additional feature flag or run-loop check.

Qualification: 19 focused cases in TypeScript and in each of the eight
native Normal/Fast and feature-flag combinations, including unknown
flags, snapshot independence, skipped absent primitives, nested
selection, whole definitions, malformed delimiters and evaluation
exactly once at compilation. Existing cactus and path cases and target
generation also pass. See README for the interface.

The Principal also clarifies that the installed Inox code base is
currently very small and locatable: do not preserve historical
semantics merely for compatibility. Migrate existing code where
needed, with actual qualification and explicit disclosure; the
validated default and feature lifecycle remain the experimental
integration discipline, not a permanent constraint on language
evolution. The next step is still `inline` and `recurse` under the
existing cactus flag; neither has yet been changed.

#### Common flag introspection: constant and mutable materializations (2026-12-26)

Principal clarification: the new experimental feature discovery is
closely related to Inox's existing activation/deactivation of interpreter
mechanisms, notably Fast mode and individual diagnostic domains.
A flag has an identity, an effective current value and a mutability
property that depends on the engine materialization. A flag need not
be a runtime variable: C++ may materialize it as a constant, removing
all associated execution-time tests. Native static Fast necessarily
reports Fast enabled; a dynamically selectable engine can change it.

The existing code already implements this distinction with
`INOX_*_NDE` macros, e.g. `de` and `check_de` become constant false
under `INOX_FAST`, while the TypeScript reference and usual native
Normal build keep mutable variables. Determine mutability from the
actual compilation options of each domain, not simply from the
Normal/Fast label. The experimental cactus and path flags currently
remain fixed at build time.

Extend the existing feature catalogue rather than creating a parallel
debug registry. Candidate future interfaces: `feature.mutable?`,
and an explicit setter for mutable flags, reusing existing mode/domain
transition functions. Keep unknown, disabled, immutable and mutable
distinct; do not silently claim to have changed a fixed value.
A compile-time conditional observes the effective value at the
moment of compilation; subsequent dynamic changes do not rewrite code
already emitted. Distinguish native CLI build-time reporting, before
VM initialization, from live VM state. No requirement to make every
flag mutable, no new branch in ordinary dispatch.

Observed separately in the existing `fast!` implementation:
its comment says it returns the previous Fast state, but it returns
the previous `de` bit, not `!(de || check_de)` as `fast?` does.
A direct probe (`fast?`, set true, `fast?`, set false, `fast?`,
printing raw values) produced 0|1|1|0|0 in TypeScript and
1|0|1|0|1 in the static native Fast build. The setter result is
therefore inconsistent with the documented previous-state contract.
Qualify and correct this separately when reconciling the interfaces;
do not infer the effective state from its current return value.

This is a recorded design clarification, not yet implementation of
the dynamic catalogue or a change to the `fast!` contract. The
immediate next construction-context increment remains inline/recurse
under the existing cactus flag.

#### FixBugsFirst: previous Fast state and related feature practices (2026-12-26)

Corrected `fast!` to return the previous effective Fast state, using the
same `is_fast_mode()` predicate as `fast?`: neither de nor check_de is
active. This returns a named boolean, not the inverted de bit or the
requested new state. Static Fast remains true even on an off request.
No new flag, change of scheduling scope, or runtime-dispatch check.
Existing source usages were inspected; no production Inox code depends
on the erroneous return. Regression first reproduced (0|1|1|0|0
instead of 0|0|1|1|0); the focused suite passes 10/10 each for
TypeScript, C++ Normal/dynamic Fast, C++ static Fast, covering both
minimal and L9 bootstrap. Feature introspection passes 19/19 in each
of these three engines; target generation passes. The full eight-way
matrix is not rerun in this narrow correction, but now includes the
new Fast contract suite for future qualification.

**Related work and practical convergence.**

- [Pete Hodgson, Feature Toggles](https://martinfowler.com/articles/feature-toggles.html)
  (2017): release, experiment, operations and permission toggles
  have different longevity and dynamism. Avoid permanent toggle debt;
  separate the decision from the code that uses it.
- [Trunk Based Development, Feature flags](https://trunkbaseddevelopment.com/feature-flags/):
  build-time, startup and runtime selection on one trunk, CI over
  meaningful permutations, retire temporary flags. Close match for
  Super Agile's shared mainline, separate activation and qualification.
- [Erlang EEP 60](https://www.erlang.org/eeps/eep-0060) and
  [erl_features](https://www.erlang.org/doc/apps/stdlib/erl_features.html):
  since OTP 25, selectable language features; known, configurable,
  enabled, per-feature information and features used by a module.
  Lifecycle statuses experimental, approved, permanent, rejected.
  Enabled runtime set is fixed at startup; module/compiler selection
  is separate. This is especially relevant to Inox's language-level
  experiments and explicit effective-state/mutability distinction.
- [Forth conditional compilation](https://forth-standard.org/standard/tools/BracketTHEN):
  nested [IF]/[ELSE]/[THEN] skip source at compile time. Close
  semantic analogue of Inox compile-if/compile-else/compile-end.
- [Rust Cargo features](https://doc.rust-lang.org/stable/cargo/reference/features.html)
  and [conditional compilation](https://doc.rust-lang.org/reference/conditional-compilation.html):
  build-time configuration predicates; cfg excludes code, cfg! yields
  a boolean. Useful distinction between exclusion and querying.
- [SQLite compile-time options](https://www.sqlite.org/compile.html)
  and [PRAGMA compile_options](https://sqlite.org/pragma.html#pragma_compile_options):
  compiled configuration introspectable through the target language.
- [OpenFeature](https://openfeature.dev/specification/sections/flag-evaluation/):
  standard application-facing evaluation and provider interfaces,
  typed flags, metadata and defaults; useful vocabulary, not a need
  for a distributed flag service in the VM.
- [Feature Toggles as Code](https://doi.org/10.1016/j.infsof.2021.106813)
  (2022), empirical study of 80 repositories: self-descriptive flags,
  sparing use, avoid duplication, remove them completely.
  [On the Removal of Feature Toggles](https://suhaib.ca/publication/2021-02-Hoyos-EMSE)
  (2021) likewise documents the maintenance/lifetime problem.

Implication: these techniques are established and complementary.
Our integration of the build, source-compilation and live engine
levels should reuse their useful distinctions. In particular consider
one descriptor per flag with effective value, ability and phase of
change (build/startup/compile/runtime), and lifecycle as distinct
properties, not an obligatory runtime boolean slot. Preserve
compile-time constants and ordinary fast paths; do not install a
distributed feature service merely to query local engine properties.
Temporary flags belong to existing owner packets; permanent modes
such as diagnostics are not disposable release toggles. Keep our
explicit code/intent dormancy and exact recovery procedure.

No additional feature interface is implemented by this note. Resume
inline/recurse construction context under the existing cactus flag.

#### First construction-context experiment: inline and recurse (2026-12-26)

Implemented the first bounded increment under the existing native
`INOX_EXPERIMENTAL_CACTUS_STACKS` flag, not a new experiment flag.
Two compiler-only fields represent pending definition flags and the
presence of unresolved self calls. Reset on definition entry and
completion. Nested syntactic blocks share this definition context.
The existing definition completion pass resolves placeholder calls
with the current name and zero address, including calls inside inline
blocks. The experimental path scans only when a self fixup is pending;
ordinary named calls in redefinitions continue to target the prior
definition. No additional VM instruction or per-call indirection.

`inline` is immediate under the flag; during construction it sets the
pending flag, otherwise it marks the last completed definition as
before. A user-defined immediate helper can invoke it through
`/inline tag.run`. `recurse` emits a placeholder direct self-call and
sets the fixup indicator. Explicit and implicit self calls preserve
their early-bound address across later redefinitions. The ordinary
TypeScript and flag-disabled native engine retain former behavior.

Qualification: 18 cases per enabled native configuration, 5 per
disabled configuration (92/92 across the eight native combinations),
plus 5/5 in TypeScript. Cases include current/last definition targeting,
reset, immediate mode, nested blocks, immediate helper, old/new mixed
calls, multiple recursive fixups, inlining recursive words, conditional
compilation, Cactus execution and invalid use outside a definition.
The whole native feature matrix, including Fast previous-state contract,
feature discovery, path continuations, physical cactus ownership and
target generation, passed. Native CLI -e expressions without an explicit
definition are wrapped in a generated verb: bare recurse there is a
real recursion, not a valid test of top-level rejection. A source file
and explicit top-level invocation were used for that rejection test.
An unbounded recursive CLI probe timed out or exhausted the stack;
no new CLI semantics or stack-growth behavior is claimed by this increment.

No change to the run loop, stack layout, ordinary calls or runtime
dispatch. No claim of measured speedup. Next: extract the smallest
reusable construction context abstraction from a second boundary
(e.g. branch fixup in a nested context), then an enclosing dialect
finalization hook. Do not invent a separate macro system or add flags
for each increment.

#### Smalltalk lessons before branch lowering (2026-12-26)

At the Principal's request, study Smalltalk before extending the first
construction-context increment to alternatives. The [Smalltalk-80 Blue
Book, chapter 26](https://rmod-files.lille.inria.fr/FreeBooks/BlueBookHughes/Blue%20Book%20Chapter%2026.html)
documents the lowering of ordinary Boolean control messages and block
iteration into relative jumps. This avoids ordinary message dispatch
and block activation in the recognized cases, but creates a semantic
distinction between specially compiled and dynamically sent selectors.

[Clément Béra's Opal compilation context (2013)](https://clementbera.wordpress.com/2013/05/28/modular-compilation-with-opal/)
is especially relevant: per-class compiler settings and per-method
pragmas can disable individual inlining families (e.g. optInlineIf,
optInlineWhile); the context also selects compilation stages. The
[2020 Pharo compiler extension example](https://cinnabar.fr/posts/2020-03-16-extending-pharo-compiler.html)
demonstrates AST plugins for compile-time conditionals and the need
to preserve scope information when extracting a block. Renggli's
[Helvetia and Language Boxes](https://www.lukas-renggli.ch/blog/phd-defense/)
extend the idea to scoped language changes and shared tools.

[Chambers, Ungar and Lee, Self (1989)](https://bibliography.selflanguage.org/implementation.html)
provide a complementary model: avoid hard-wired control selectors by
specialization and inlining, invalidate dependent compiled methods on
program changes, and reconstruct inlined frames for debugging.
Inox does not currently need to reproduce Self's speculative runtime
optimization or invalidation machinery: its ordinary compiled calls
already deliberately preserve the selected definition's address.
Explicit dynamic lookup and message dispatch are different contracts.

Candidate next increment: distinguish the actual bound control
implementation from its spelling; allow a compilation context to
select or decline lowering of that implementation. Recognize only
literal blocks with proven equivalent execution/cleanup behavior;
preserve the ordinary block path when a block is supplied dynamically
or the proof is unavailable. Test redefinition before/after compilation,
nested alternatives, nonlocal returns, local scope, finalizers and
control-stack observations; compare emitted Cells and real timings.
Do not assume that eliminating a block frame is unobservable. A local
compilation option is not a new engine feature flag. Prefer a small
experiment on a known early-bound primitive over a parser special
case for the token spelling or a premature general optimizer.
No implementation or new flag in this study.

#### Explicit construction directives before inference (Principal clarification, 2026-12-26)

Do not turn the compiler into a complicated recognizer of optimization
opportunities. Prefer explicit programmer-directed construction through
ordinary immediate Inox verbs; these may emit code, record unresolved
references, resolve them and manage local construction contexts. The
compiler core should supply the smallest reusable operations, not
hardcode each structure or try to infer the programmer's intent.
A bound definition can carry an explicitly declared compilation action;
this does not require pattern recognition or a general AST optimizer.

The [Forth control-flow stack rationale](https://forth-standard.org/standard/rationale#rat:usage:controlstack)
and [IF](https://forth-standard.org/standard/core/IF),
[ELSE](https://forth-standard.org/standard/core/ELSE),
[BEGIN](https://forth-standard.org/standard/core/BEGIN) provide a
close example: immediate construction actions manage unresolved
origins and destinations on a compile-time stack. An alternative can
be constructed directly, without first compiling blocks and then
trying to eliminate them. Use stable indices into the construction
buffer rather than raw pointers across buffer growth. Preserve the
ordinary dynamic block forms; explicit branch-building forms can
have their own specified semantics. No adoption of Forth spelling,
new syntax, additional flags or general optimizer is implied.
Next experiment: expose minimal emission/mark/resolution operations
and express one nested control form in Inox, qualifying the generated
code. Keep compilation-context overhead off the execution hot path.

#### Explicit forward branch construction in Inox (2026-12-26)

Second construction-context increment under the existing cactus flag.
Two compiler operations emit and resolve a forward branch, plus two
single-Cell runtime primitives whose value is a relative displacement
from IP after dispatch. No extra opcode type or run-loop branch.
The bootstrap implements branch-if/branch-else/branch-end as ordinary
immediate Inox definitions using the compile-time data stack, gated by
feature introspection. The compiler does not recognize their spelling.
No automatic transformation of existing alternatives, no new flag.

Pending origins are stable buffer indices, recorded in an ordinary
Inox stack, allocated only when needed and released at definition
completion. The list preserves emission order, so resolving ELSE's
earlier origin leaves its new jump pending. Reject unknown origins,
cross-block resolutions and unfinished origins on closing a literal
block or definition. This is a minimal branch-specific construction
obligation, not yet a general semantic-context or dialect hook.
Only forward branches are implemented. The explicit form shares the
containing activation; return and finalizers therefore have their
ordinary containing-activation semantics, not an implicit block's.

Reality tests: the literal two-way alternative with condition
1 1 = and values 42/99 has 8 Cells vs 13 for two blocks plus if-else
(includes final return, no debug-info), and control-depth is one Cell
lower inside the selected arm in both Normal and Fast. The actual
branch displacements are 2 and 1 Cells. No CPU speedup claimed or
throughput benchmark in this increment.

29/29 focused tests in each of four cactus-enabled native
configurations; 3/3 in each of four disabled configurations and
TypeScript (131/131 total). Includes nested and empty arms, zero
displacement, buffer and pending-stack growth, inline relocation,
recurse, local access, return and finalization, user-defined immediate
directives and invalid origins. Existing fast!, introspection,
construction-context, cactus and path suites passed across the
applicable native combinations; target generation passed. The
monolithic Normal matrix was interrupted by the execution channel
before its last combined configuration completed; targeted tests
were used for the remainder and Fast configurations. Do not claim
the whole matrix wrapper (including every physical ownership probe)
ran to completion. The matrix now accepts bounded configuration
selection. One incorrect disassembly probe passed a tag instead of
the definition address; rerun with the proper operand confirmed the
expected code. No production effect. Next: factor only the common
construction operations demonstrated by these two increments,
and consider explicit backward destinations before new syntax.

#### Common construction markers and branch timing (2026-12-26)

At the Principal's request, measure the explicit alternative at
2d80c88 before extending its construction machinery. Same native
Fast Cactus-enabled engine, ARM64 CPU 1, GCC -O2, six randomized
pairs of two-million-iteration loops per condition; results
checked. Medians in ns/iteration, blocks versus flat: always true
191.50 versus 176.25 (-7.96%); always false 190.00 versus 174.75
(-8.03%); alternating 205.75 versus 193.75 (-5.83%).
Full loop including condition and counter, not isolated branch cost;
compilation and output excluded. Raw observations and reproducible
harness in experiments/branch-construction-20261226/.

Extend immediate and operator, and the existing hidden metadata
setter, to the same explicit pending-flag operation as inline.
All four words are immediate under the existing cactus flag.
Inside a definition they mark its construction, outside they mark
the last completed definition. Existing immediate! must defer the
action explicitly (/immediate tag.run), preserving its ordinary
non-immediate behavior, including the Forth dialect. No new flag,
runtime dispatch or data representation. This factors existing
functionality rather than introducing a general optimizer.
Hidden lookup remains unimplemented; only the header bit changes.
No-inline is a candidate public directive, not implemented here;
block, primitive and dynamic flags describe internal representation.

Final targeted tests: construction context 31/31 each in native
Fast (cactus only) and Normal (both experiments), 10/10 each in
native Fast without experiments and TypeScript. Existing explicit
branch suite passes in those native materializations (29/29 on,
3/3 off); feature introspection, Fast contract, combined cactus/path
tests and target generation pass in the selected configurations.
Full eight-way matrix not rerun. Actual Forth source-file probe
passes (an initial CLI -e expression is not suitable for that
dialect-switching source). Existing behavior outside the experiment
is unchanged. No deployment.

#### Backward destinations and explicit counted branches (2026-12-26)

Principal requested prior-art review and only simple, profitable
optimizations. [Forth BEGIN](https://forth-standard.org/standard/core/BEGIN),
[UNTIL](https://forth-standard.org/standard/core/UNTIL) and
[REPEAT](https://forth-standard.org/standard/core/REPEAT) establish
the symmetry of forward origins and backward destinations.
[Lua 5.4 VM](https://www.lua.org/source/5.4/lvm.c.html) specializes
numeric-loop preparation and iteration. [Gforth static
superinstructions](https://www.complang.tuwien.ac.at/forth/gforth/Docs-html/Static-Superinstructions.html)
avoid producing intermediate comparison booleans. [JVM instruction
set](https://docs.oracle.com/javase/specs/jvms/se24/html/jvms-6.html)
also has fused compare-and-branch operations.
Retain direct branches, bottom-tested loops and one explicit fused
counted branch. A comparison-and-branch family is a candidate only
when actual use warrants it; no pattern optimizer, unrolling, JIT,
new flag or stack representation change.

Implemented compile.mark and compile.back using stable buffer indices
and the existing pending stack, with distinct names for unresolved
origins/destinations. The same remember/take/emission operations now
serve both directions. The library implements BEGIN/AGAIN/UNTIL and
WHILE/REPEAT equivalents as Inox immediate verbs. Branch.next is
the single additional runtime primitive: decrement a positive integer
at TOS and branch if nonzero, leaving the resulting Cell in place.
Normal checks the positive integer contract; Fast uses the ordinary
explicit primitive preconditions. For zero trips, guard entry.
No automatic lowering or modification of existing loop semantics.

Reality Test: 27/27 focused loop cases each in native Fast Cactus and
Normal with both flags; 3/3 each in Fast without flags and TypeScript
(60/60). Existing branch, construction, introspection, Fast mode,
combined Cactus/path and target-generation tests passed in selected
configurations. Full eight-way matrix not rerun; focused suite added
to it. Actual negative relative Cells, nested loops/blocks, inlining,
buffer growth, invalid destinations and zero-trip guard tested.

[Raw measurements](../experiments/loop-construction-20261226/):
same Fast engine, ARM64 CPU 1, GCC -O2, six randomized rounds,
4M iterations each. Pretest blocks/flat 37.50/33.25 ns (-11.33%),
posttest 32/30 (-6.25%), counted useful loop blocks/flat/fused
64.875/61.75/35.125 (-45.86% versus blocks, -43.12% versus flat).
Ordinary arithmetic and named-local spot checks versus 3da1ac6:
37.50/37.50 and 81.125/80.625 ns. No detected regression on these
two workloads; no universal guarantee. The code remains experimental
on canonical master. No deployment.

#### Source transclusion and familiar preprocessor forms (2026-12-26)

The Principal asks to explore transclusion and familiar C-preprocessor
spellings where useful, in the context of the flexible uppercase style
convention (see [naming conventions](naming-conventions.md)). Do not
adopt a second preprocessor or assume C macro semantics.

Related work: [GCC include operation](https://gcc.gnu.org/onlinedocs/cpp/Include-Operation.html)
inserts a file's tokens into the surrounding compilation, including
fragments of statements; [line control](https://gcc.gnu.org/onlinedocs/cpp/Line-Control.html)
retains source locations. [Forth INCLUDED](https://forth-standard.org/standard/file/INCLUDED)
saves the input-source specification, processes a new source, then
restores the parent. [Rust include!](https://doc.rust-lang.org/std/macro.include.html)
parses an expression or item in the surrounding context, with explicit
unhygienic semantics. [Noweb](https://www.cs.tufts.edu/~nr/noweb/)
supports named code fragments and source line mappings. [Ted Nelson's
transclusion](https://www.cni.org/resources/historical-resources/technological-strategies-for-protecting-intellectual-property-in-the-networked-multimedia-environment/a-publishing-and-royalty-model-for-networked-documents)
adds identity and a link back to the original context. Inox can combine
source inclusion with provenance without implementing Xanadu.

Current Inox: primitive_eval restarts the singleton tokenizer, resets
dialect/position, allocates a fresh parse_stack, and frees construction
storage at EOF. It is not a nested source-inclusion mechanism. The
historical source word is registered only in TypeScript and eval_file
starts an independent processor evaluation. tokenizer_restart already
has a TODO for stacking state. import-dialect imports aliases, not
source. debug_info_file/line/column are existing provenance facilities.
The tokenizer already substitutes simple dialect aliases before special
form handling. A scratch native Fast probe (existing cactus executable)
defined an immediate mark that emits 42, then
`"#include" "mark" alias` or `"INCLUDE" "mark" alias`;
both spellings emitted 42 in a definition. Without the alias,
`#include` is the ordinary tag include. This demonstrates feasibility
of presentation aliases, not implementation of inclusion.

Candidate minimum: push a new input source, retaining its identity,
location and parent tokenizer continuation, while continuing the same
evaluation loop and parse/construction context. On nested EOF restore
the parent input, not finalize the current definition. Preserve
lookahead, source coordinates, dialect and lexical boundary behavior.
Change source only at token boundaries initially; do not allow partial
tokens/comments to straddle source boundaries. Keep source frames
distinct from parse and semantic construction frames. Resolve relative
local paths against the including source, detect active-source cycles
and test missing sources and nested conditionals. A skipped compile-if
branch must not open its includes. Reuse existing file reading and
debug metadata; no checks on each ordinary runtime instruction.

Then implement one immediate INCLUDE operation with an explicit
source reference; C-like #include spelling is a possible dialect alias,
not a new global keyword. Test both top-level complete files and
fragments inside a definition; retain current local/branch/fixup
context and restore origin on return. A first version should use local
files; named fragments, explicit text ranges, immutable Git references
and richer build receipts can follow only as useful. Distinguish source
reference, resolved bytes/revision, and compiled result: later changes
to source affect subsequent compilation, not automatically existing
early-bound code. No network resolution, macro substitution engine,
new flag, implementation or adopted directive syntax in this study.

#### Text streams as the general input-source model (2026-12-26)

The Principal identifies streams as another source of text. Treat a
string, textual Range, file, terminal, pipe, socket or programmable
generator as different providers of text, not different tokenizers.
Forth [SOURCE](https://forth-standard.org/standard/core/SOURCE),
[REFILL](https://forth-standard.org/standard/core/REFILL) and
[INCLUDED](https://forth-standard.org/standard/file/INCLUDED) separate
provider, buffer, cursor and nested source specification.
[Lua load](https://www.lua.org/manual/5.4/manual.html#pdf-load)
accepts a reader function producing successive pieces of source.
Reuse the existing Inox direction, rather than introduce another parser.

Actual code: TextStreamIterator.next(): Text dates back at least to
c3b3326 (2022-12-25). tokenizer_set_stream exists but has no caller in
lib/inox.ts. Native toker_stream is a descriptor; process_whitespaces
attempts refill, but its simulated EOF space also overwrites the first
character of a successful refill. refill_next pads beyond the current
buffer with spaces rather than looking across chunks. Raw input and
input-until still use the finite-text cursor. The native fast_getline
uses singleton buffer state, discards buffered data when switching
descriptors, adds a newline to a final unterminated line, and treats
an overlong line or read failure as EOF. The native REPL independently
evaluates each line. These are inspection findings, not qualified
streaming behavior or new bug reproductions.

Keep three distinct operations: refill the same source, suspend/resume
a provider, push/pop a different source (transclusion). Transport chunk
boundaries must be lexically invisible, including split identifiers,
comments, quoted strings, newlines and UTF-8 byte sequences (decode
before exposing text or preserve decoder state). Source boundaries
initially occur between tokens, not inside them. Keep source identity,
cursor/offset, line/column, lookahead and buffered remainder together.
Keep parsing and construction state across refills and nested sources.
A forward-only source need not support seek or replay.

Candidate minimal synchronous provider: next nonempty text chunk,
explicit EOF, or error; later asynchronous readiness/suspension must
not be mistaken for EOF. Empty data is not inherently EOF. Preserve
the ordinary direct buffer cursor and invoke providers only for refill
or lookahead across a boundary, not per character. No new runtime hot
path checks. A finite string is a trivial provider; file/pipe adapters
and a synthetic chunk producer can exercise the same interface.
Use existing L9 generator rendezvous as a later adapter, not as a
mandatory dependency of minimal-core tokenization. A synchronous
compile may pull a producer; a genuinely asynchronous compiler needs
resumable owned source/parser/construction state and well-defined
scheduler/lifetime boundaries. Do not introduce a Task per stream
or implement distributed/migratable compilation prematurely.

Next experiment: qualify one finite text source and one deterministic
chunked provider using identical token streams, positions and compiled
effects, including all split positions of small fixtures, 4-character
lookahead, empty chunks, true EOF, errors, long lines and raw input.
Then stack finite sources, check nested EOF and restore parent buffers;
then file and pipe adapters, and interactive multiline REPL if useful.
Use bounded buffering (retain necessary lexical/lookahead context)
and measure against contiguous-text baseline before generalization.
No implementation, new flag, deployment or adopted provider API yet.

#### Streams beyond text: lessons from Go and Node.js (2026-12-26)

The Principal asks to explore streams more broadly, particularly Go
and Node.js. The tokenizer is a first useful consumer, not the boundary
of the concept. Distinguish a general incremental sequence of Cells
or chunks from byte/text adapters, and from Toubkal's reactive-set
semantics (add/remove/update rather than only ordered delivery).

[Go io](https://pkg.go.dev/io) demonstrates minimal independent read,
write and optional close/seek contracts, partial reads/writes, explicit
EOF/error and composition (Copy, LimitReader, MultiReader, TeeReader,
MultiWriter). Copy can delegate to WriterTo or ReaderFrom capabilities
instead of always routing through a generic intermediary. io.Pipe is
a synchronous byte rendezvous without an internal buffer; it must
handle partial consumption of one write, unlike a Cell message.
[bufio](https://pkg.go.dev/bufio) adds buffering and scanning separately;
a borrowed ReadSlice is invalidated by subsequent reads.
[Rust BufRead](https://doc.rust-lang.org/std/io/trait.BufRead.html)
separates fill_buf from consume, a useful model for an Inox Range
view of currently available data, with explicit lifetime and cursor
advancement. No mandatory static typing or ownership language implied.

[Go iter](https://pkg.go.dev/iter) and its [range-functions
design](https://go.dev/blog/range-functions) separate push callbacks
from pull next/stop; single-use iterators need not be replayable.
Early consumer termination must release producer resources.
[Go pipelines](https://go.dev/blog/pipelines) show upstream cancellation
when a downstream stage stops early, especially with concurrent stages.

[Node streams](https://nodejs.org/api/stream.html) expose Readable,
Writable, Duplex and Transform, sync/asynchronous production,
async-iterator consumption, pipeline cleanup, and backpressure
(write returning false, drain, configurable highWaterMark; the latter
is a threshold, not a universal hard memory bound).
[Node iterable streams v26.9.0](https://nodejs.org/download/release/v26.9.0/docs/api/stream_iter.html)
are explicitly experimental behind --experimental-stream-iter.
They separate pull/pullSync and push, amortize awaits using batches
of byte chunks, distinguish stateless and stateful transforms, and
offer explicit backpressure policies including strict limits.
Study the mechanisms, not wholesale adoption of the API.

Inox already has L9 rendezvous-core used by port and generator, with
two-sided exchange, independent non-consuming readiness, withdrawal
of pending offers and close-because. message-queue supplies bounded
message buffering, but capacity is in messages and current close
rejects gets rather than promising a graceful drain. Neither is yet a
general stream contract. Reuse these as optional adapters. Default
a local lazy pipeline to pull and ordinary calls or intra-Task
coroutines; materialize separate Tasks only where independent progress
is useful. A synchronous callback chain can often suffice.
Backpressure is naturally propagated in a strictly demand-driven
pipeline absent independent prefetch; push needs explicit credits or
bounded pending data and wakeup. A queue of 10 chunks is not a byte
budget unless chunk sizes are bounded too.

Candidate incremental operations: source, sink, transform, transfer,
limit/take, concat, filter/map, optional buffer and tee. Distinguish
normal end with possible transform flush, temporary unavailability,
failure, early stop/cancellation and close of an owned resource.
Partial final data must not be discarded. For a finite local stream,
never require asynchronous machinery or a scheduler hop for every
chunk, much less every byte/Cell. A direct buffer/Range plus cursor
is a useful fast path; borrowed views must remain valid until release
or be copied/pinned. Multiple consumers require explicit policy:
split work, duplicate all data (possibly slowest-reader pressure),
or intentionally lossy observation. Do not equate streams and
pubsub or assume replay, seek, fanout, infinite length or concurrency.

Next: keep the previously scoped tokenizer refill experiment as
the first consumer, expose only the smallest synchronous provider
contract proved by it. Test generated finite streams, transforms and
early stop before adding asynchronous adapters. Qualify chunk-size
effects, allocations, copy volume and peak retained memory; distinguish
bounded buffers from total source size and from pending producers.
Then explore composition with L9 rendezvous, cancellation, and
intra-Task generators when those are qualified. No new stream class
hierarchy, flag, API adoption or implementation in this study.

#### The Stack as a privileged abstraction of Inox (2026-12-26)

The Principal observes that stacks occupy a position in Inox comparable
to lists in Lisp, and considers stacks more frequently useful in
practice, while recognizing that either can represent the other.
This is a design preference, not a claim of greater computational
expressiveness or a requirement to replace all collections.

A stack makes the active frontier, nesting, accumulation and restoration
particularly direct. Contexts of execution, construction, source
reading, immediate evaluation and dialect selection can all use stack
discipline where appropriate. A depth counter is sufficient when
individual frames carry no distinct state; deferred actions may justify
materializing frames. The return trampoline already demonstrates that
an Inox collection may be used directly as an execution stack.

Study context entry, normal continuation, finalization before restoration,
restoration, and continuation after restoration. Exceptional unwind
must preserve cleanup obligations but must not blindly execute normal
success continuations. Suspension is distinct from closing. Deferred
source inclusion requested within immediate evaluation is a concrete
candidate for a post-restoration continuation. Prefer postfix
construction (`{| "square.nox" INCLUDE |}`, prospective), not extra
prefix-tokenizer syntax; the included text must be compiled in the
restored mode rather than executed in the immediate mode.

Investigate the common abstraction through existing stacks and their
operations, not a prematurely universal Context class or a new stack
for every conceptual role. Preserve direct addressing and ordinary
push/pop/call/return costs. Cactus stacks can extend linear nesting when
multiple live branches share an ancestor. Logical unification of these
mechanisms need not entail uniform physical representation.
No implementation or new primitive is implied.

### Search-specific optimization and inline local caches

The Principal rejects a universal fork-aware predecessor operation and
prefers studying each kind of stack search individually, preserving
its particular performance properties. Searches already bounded by
a physical base can handle a fork outside their linear inner loop.
Mandatory named-local searches currently omit the physical bound
check in native Fast; their optimization deserves separate treatment.

The Principal suggests a small cache in the executable definition
itself (self-modifying code), retaining a heuristic for locating a
named local without another linear scan. The historical
`primitive_cached_local` already explores this idea, dating to commit
[9750483](https://github.com/JeanHuguesRobert/Inox/commit/9750483)
(2023-06-06). It stores a previous CSP and a located Cell address
in the instruction's value and adjacent operand Cell. The current
compiler's handling of `$xxx` still has a TODO to use this primitive;
ordinary reads use `local` and stores use `local!`.

This historical primitive is not yet a qualified inline cache.
Review its hit-path dereference and advancement over the operand,
and the cache validity contract. Equal physical CSP alone is not
proof that the same activation or nearest named Cell is still live.
A candidate relative offset can survive relocation or changes of
activation when the frame shape is proven invariant; merely finding
the same name at the predicted position does not rule out a nearer
shadowing local. For dynamic lookup, define a sufficient validity
guard or fall back to the existing search. Do not introduce global
per-push bookkeeping just to maintain a speculative cache. Keep
cross-fork lookup, physical memory lifetime, early binding, and
dynamic name resolution distinct. Compare direct static offsets
where provable, guarded inline caching, and linear lookup on realistic
workloads before adopting any new fast path. No code change or
performance result is implied.

### Super Agile integration of experiments (Principal decision, 2026-12-26)

Keep the validated and experimental C++ reference interpreter builds on
the same canonical mainline; separate integration from feature activation.
Use independent compile-time experimental flags, initially with the C++
preprocessor, rather than a divergent development branch or a per-operation
run-time test. The existing Normal/Fast distinction remains orthogonal.
The continuation-driven path prototype is the first actual feature to
exercise this policy. Its flag is off by default. See the
[implementation and build contract](../README.md#super-agile-experimental-native-features-26-december-2026).
Use this mechanism for the Cactus Stack experiment. The first scoped native increment is described above; the full stack design remains unqualified.

### Related work: Cilk and libfork (2026-12-26)

Frigo, Leiserson and Randall, [The Implementation of the Cilk-5
Multithreaded Language](https://www.cs.tufts.edu/comp/250RTS/archive/charles-leiserson/cilk5.pdf)
(PLDI 1998), formalize the work-first principle: minimize overhead on
total work rather than on the relatively infrequent critical-path
scheduling operations. Cilk-5 uses fast and slow procedure clones,
continuation stealing, and an implicit sync before a procedure returns.
This supports our preference for charging fork machinery at selected
boundaries rather than in ordinary execution. Cilk's lexically scoped
C variables are not a solution to Inox dynamic named lookup.

Lee et al., [Using Memory Mapping to Support Cactus Stacks in
Work-Stealing Runtime Systems](https://pdos.csail.mit.edu/~sbw/papers/pact183a-lee.pdf)
(PACT 2010), compare seven stack-management strategies and preserve
native frame addresses with thread-local memory mapping in Cilk-M.
Inox controls its own Cell addressing and need not reproduce the
native ABI or memory-mapping machinery.

Williams and Elliott, [Libfork: portable continuation-stealing with
stackless coroutines](https://arxiv.org/abs/2402.18480) (2024), sections
II-D and III-A/B/E, combine strictly nested child lifetimes with
contiguous geometric stacklets. Their allocator grows a segment
chain on demand, retaining at most one appropriately sized empty
stacklet per stack to mitigate hot splitting. Fork executes the child
first, making the parent's continuation available for stealing;
join/return have shortcuts when no steal occurred. Their stack-memory
bound depends on the strict computation and scheduler assumptions,
not on the tree representation alone.

The [libfork README](https://github.com/ConorWilliams/libfork#exceptions)
documents an explicit join obligation: returning or throwing out of
a live fork-join scope without joining is undefined behavior. It also
documents that an escaped child exception is delivered at the parent's
join. Joining at task completion alone does not protect a local whose
scope ends earlier. Inox should investigate enforcing the stronger
anchor invariant at the return/unwind boundary of the actual owning
activation, not merely at Task exit. Our existing on-return trampoline
is a candidate mechanism; this is not yet a qualified implementation.

Reuse the ideas, not necessarily the C++ coroutine implementation.
Prioritize scoped linear extension of the control stack, then nested
suspended generators, then stack-dependent cooperative Tasks. Keep
the VM's direct arithmetic and separate named search, frame ownership,
exception visibility, and scheduling. Consider lazy materialization
and a bounded reusable segment cache after measuring the simple
implementation. Work stealing across native threads is a separate
stage from cooperative scheduling; the above bounds and published
performance results do not transfer automatically to Inox.
