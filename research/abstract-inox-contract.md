---
title: AbstractInox — observable semantic contract
author: GPT-6.2, under Jean Hugues Noël Robert's direction
date: 2026-11-29
last_modified_at: 2026-12-24
canonical_url: https://github.com/JeanHuguesRobert/Inox/blob/master/research/abstract-inox-contract.md
last_stamped_at: unknown
status: working-paper — evidence-bounded contract (not a complete language specification)
document_role: source
visibility: public
affiliation: unknown
license: unknown
update_policy: UP-DEFAULT-REVIEWED
provenance:
  origin_type: repository
  origin_repository: JeanHuguesRobert/Inox
  origin_ref: d28fdf578c3934e19c41a0edc54b600aae5edee8
  origin_date: "2026-11-29"
  derived_from: []
review:
  status: unreviewed
  reviewed_by: []
language: en
document_kind: technical-contract
---

# AbstractInox — observable semantic contract

One language, several materializations. AbstractInox describes observable language behavior, not a universal physical Cell layout. The historical TypeScript engine is the differential reference for working behavior, subject to separately evidenced FBF corrections. JavascriptInox is an independent experimental materialization; native C++ is a separate convergence target. This contract consolidates the decisions of [#41](https://github.com/JeanHuguesRobert/Inox/issues/41) and [the materialization policy](two-versions-scripting-vs-system.md), against Inox master `8278834843e8a3e50fc38c48d6f21b34a7ae4503`. It neither changes existing semantics nor establishes universal backend conformance.

## Core and evidence

| Contract | Observable requirement | Evidence at baseline |
| --- | --- | --- |
| Cell | Logical name, type and value are distinct. Copying a Cell must not implicitly duplicate a referenced object. | toy-runner.test.js: Cell identity (JS); shared object core cases (tested subset). |
| Data and control | Distinct logical data and control stacks; IP selects execution; a compiled call returns to its continuation, including nested calls. Stack depths need not have identical numerical representations across engines. | toy-runner.test.js, source-control.test.js, l9-source.test.js; historical control-depth FBF. |
| Definition | A defining verb may produce further executable verbs during execution. Published definitions are callable; an unfinished definition is not published. | toy-runner.test.js, source-control.test.js. |
| Binding | Compiled direct calls and bound executable references retain their selected definition; symbolic invocation resolves the current dictionary. | toy-runner.test.js, source-control.test.js: redefinition. |
| Block and local | A block is executable code; local lookup follows dynamic invocation scopes, not an implicit host lexical closure. Returning restores caller context. | source-control.test.js: escaped blocks, nested targets, failure cleanup. |
| Invocation | Positional stack values, named local formal parameters and named data-stack Cells are distinct protocols. Preserve argument order, names and receiver conventions where specified. | source-control.test.js: run-with-it, run-with-parameters; definition-source.test.js: named literal; not full named-argument conformance. |
| Object and method | Preserve object identity and observable named fields, late method lookup and inherited behavior for tested L9 subset; do not substitute JS prototype lookup for Inox classes. | l9-source.test.js: canonical source, fixed/extensible objects and class dispatch; five explicit deferred cases. |
| Explicit capture | A captured runnable is explicit executable code plus attached Cells, not a host closure. A captured verb may itself execute according to its symbolic/bound semantics. | l9-source.test.js: attach with symbolic and bound verbs; general partial and shared boxes not yet established across engines. |

All test paths above are under [experiments/javascript-inox](../experiments/javascript-inox/). The baseline campaign recorded in #41 was 232 passed, 5 deferred, 0 failed. The evidence is bounded to cases exercised; this table is not a claim of full parity.

### Method invocation invariant — Principal decision, 2026-12-13

The positional input contract at every dynamic method entry is:

    ( arg1 ... argN receiver -- result1 ... resultM )

Arguments are pushed in source order, then the receiver is pushed last,
at TOS. A receiver can be an immediate value or an object reference.
Method resolution uses the receiver's class, independent of method arity.
A method bound with it-method{ consumes that receiver into a dynamically
scoped it binding; it does not consume any positional argument implicitly.
Inheritance, late lookup, symbolic method selection and receiver paths
must preserve the same input sequence. Dispatch metadata is internal and
must not leak into method arguments. The unknown-name interpret fallback
passes the name as an argument with the original receiver at TOS.

Postfix arg1 arg2 receiver .method and receiver .method( arg1, arg2 )
converge at dispatch; the latter evaluates and saves the receiver before
evaluating arguments. Keyword and block calls follow the same invariant.
A nested receiver path resolves the target without consuming its arguments
or binding it twice. This is a calling convention, not a requirement that
all methods return the receiver, nor a change to the physical Cell layout.

The receiver-last invariant also applies to every qualified primitive or
verb that denotes an operation on a receiver. A direct class.method
invocation and dynamic .method invocation share the same stack effect and
dictionary identity. No compatibility adapter namespace is introduced.
For example: ( value stack -- ) is stack.push and .push, in all profiles.
array.push, list.push, queue.push and queue.enqueue follow the same rule.
The internal implementation functions (such as stack_push(target, cell))
are not Inox calls; their host-language argument order is independent.
Ordinary non-method operators retain their own documented stack effects.

Historical receiver-first collection and object operations are defects to
migrate, not alternative calling conventions. Migration must preserve the
relative order of non-receiver arguments until their individual contract
has been reviewed. Indexed mutation uses ( index value receiver -- ) for
stack.put, array.put, and .set, matching the natural .set(index, value)
syntax. Both indexed primitives share the same implementation and bounds
rules: allocated slots may be written, append at the logical length
grows an extensible receiver, and unallocated sparse gaps are rejected.
Object access and other remaining inconsistent operations are tracked
in #34.
Existing compiled programs using an obsolete stack effect must be rebuilt
from migrated source. No backward compatibility layer is required.

Evidence and future conformance: scripts/test-method-protocol.js, the
shared differential runner and [#34](https://github.com/JeanHuguesRobert/Inox/issues/34).
The invariant applies to all AbstractInox materializations even where
an experimental profile has not yet implemented a particular call syntax.

## Materializations and profiles

JavascriptInox uses JS object Cells, arbitrary JS values and functions receiving vm, an addressable code/persistent Cell array, direct value and control-frame references, and lazy explicit local scopes (24 December 2026; initially address-index stacks). JS object lifetimes are delegated to the host, while logical memory is managed by the runner. The historical engine uses packed Cells and native-style allocation; a C++ implementation can use different layout, dispatch, ownership and optimizations. Physical pointer widths, exact stack-depth counts, tag numbers, host objects, garbage collection, instruction counts and resource ceilings are not universal semantic requirements merely because one engine uses them.

Classify each operation as semantic kernel, portable Inox library, optional native acceleration, or host adapter. Use the smallest implementation justified by actual needs. Libraries may depend on additional profile capabilities; do not force all L9 or browser operations into the minimal bootstrap.

### Foreign libraries and active portability — Principal decision, 2026-11-29

The adopted principle of active portability is that a system must be capable of organizing the replacement of its own dependencies (see [Fractanet, active portability](https://github.com/JeanHuguesRobert/FractaVolta/blob/main/research/fractanet.md#221-active-portability-and-chosen-interdependence--principal-decision-2026-11-29)).

For FFI, do not design a universal binding system in anticipation of unspecified uses. Given a concrete need, a coding agent can inspect a foreign library, select the appropriate interoperation mechanism for the current Inox materialization, generate the necessary glue, test it and retain the adapter. Prefer direct host values and primitives where available; introduce handles, proxies or marshaling only where required by the actual boundary. Factor recurring mechanisms after observing real adapters. Preserve a portable observable contract where the same capability is required on another materialization, without imposing identical physical representations or dependencies. This is an architectural direction, not a newly implemented FFI, an ABI decision or an additional mandatory kernel feature.

### Organic Development and agent-programmed means — Principal direction, 2026-12-13

The [Programmable Fractanet rationale](https://github.com/JeanHuguesRobert/FractaVolta/blob/main/research/fractanet.md#222-organic-development-and-the-changing-economics-of-programming--principal-testimony-and-direction-2026-12-13) connects the Principal's lifelong practice of short organic development cycles to the falling cost of producing code with Coding Agents. Human finalities can increasingly be expressed in natural language, while their means are executable Inox programs rather than an ever-growing configuration language. The first proposed Web experiment is the Looking for Gaffory directory: native Inox composition of HTML and table components, with minimal foreign adapters and observable cross-runtime tests. Factor shared vocabulary from real uses. Keep the finality, executable means and evidence distinct. This is a library-development direction, not a change to AbstractInox semantics.

The Principal's [Wiki Renaissance direction](https://github.com/JeanHuguesRobert/cogentia/blob/main/research/cogentia_commons_living_corpus.md#the-wiki-renaissance--programmable-and-confederated-hypertext-principal-direction-2026-12-13) reconnects this work to the historical Inox [living organism and genotype/phenotype vision](https://github.com/JeanHuguesRobert/Inox/blob/309f050836034535aab28a332ee9612f973a01ca/README.md) and SimpliWiki's executable hypertext. Domain dialects should be easy to grow organically, retaining access to general computational constructs rather than artificially limiting all programs to a configuration schema. Compiled verbs remain reusable across dialects as specified; this direction neither establishes full dialect conformance across runtimes nor changes the language contract. A prospective `inox-web` vocabulary should emerge from executable library tests, starting with Gaffory.

The [Agent Accessibility direction](https://github.com/JeanHuguesRobert/cogentia/blob/main/research/cogentia_commons_living_corpus.md#agent-accessibility--observable-executable-wikipages-principal-direction-2026-12-13) adds a concrete testing objective for WebInox: co-design browser-side executable verbs and their machine-readable observation surface. Use semantic identities, correlated events and observable state transitions to make a WikiPage intelligible to a Coding Agent. Preserve independent reader-visible assertions; the implementation's own trace is diagnostic evidence rather than a self-certifying test. Start with the Gaffory table and reuse existing host events where appropriate; no new kernel primitive or universal trace format is specified.

### Numeric representation and indirection — Principal clarification, 2026-11-29

Distinguish the abstract numerical value domain from the cost of its materialization. In particular, identify profiles where a wide value requires an additional level of indirection. The historical 64-bit Cell contains a 32-bit payload and a separate 32-bit info word: int32 and binary32 fit immediately, whereas full int64/binary64 require another representation (e.g. referenced immutable payload, or a separately specified multiword inline representation). A wider Cell profile may hold the full payload directly. JavascriptInox can use a host Number or BigInt in its value slot without imposing an additional Inox-level box; the host engine's own allocation and indirection remain implementation costs, not guaranteed absent. Dense specialized arrays may store wide values directly without per-element Cells. These are representation candidates, not newly adopted numeric types or ABI choices. Preserve the abstract numeric type and exact value through serialization independently of immediate/indirect storage; an internal immutable numeric allocation does not by itself imply user-visible mutable box identity. Report extra dereferences, allocations, Cell widths and locality per profile, and measure representative workloads before selecting a representation. The existing JS bridge narrowing defect is separate from this materialization question.

## Images and execution state

A compiled-definition image is not an activation snapshot. The current experimental `inox.stage1.definitions.v0` captures supported scalar literal Cells, named symbolic imports and relocatable definition calls; it rejects runtime-literal instructions, nonportable values and unreachable or shadowed definition addresses rather than changing their meaning. Link imports in the target VM. The existing [stage 5 round trip](../experiments/javascript-inox/IMAGE-STAGE5.md) and [XNX tools](../tools/inox-image/README.md) are distinct contracts. Do not serialize host object references or arbitrary functions as if portable.

Before extending images, establish which graph of definitions, explicit captures and mutable state is to be transported; preserve aliasing and bound versus late resolution, and distinguish runtime-local address identity from portable references. Reject unsupported cases without silently flattening identity. No new image format is selected here.

## Next validation frontier (#41 B/C)

- Probe historical `attach`, `partial` and `block.partial` with two or more distinct values, zero captures, symbolic and bound verbs, and repeated invocation. Establish exact stack order and error behavior before adding JavascriptInox support.
- Probe reference aliasing and mutable boxes separately; do not introduce implicit lexical closure semantics.
- Once behavior is established, implement only the missing subset demanded by these cases. Compare historical CLI and both JS readers; assert data/control stack outcomes and unchanged definitions where applicable.
- Add image capture/load probes only for the portable graph contract actually selected; preserve v0 rejection for unsupported input unless deliberately versioned.
- Resume Image Zéro through reproducible compiler stages after relevant blockers are understood.

## Coordination

[#42](https://github.com/JeanHuguesRobert/Inox/issues/42) owns L8/L9 library ports and their primitive requirements. Cooperative tasks, suspension, exceptions and promises require their own observable tests; this synchronous JS subset does not establish those contracts. [#5](https://github.com/JeanHuguesRobert/Inox/issues/5) owns historical C++ FBF; [#27](https://github.com/JeanHuguesRobert/Inox/issues/27) owns bounded Micro M1. Native FBF and independent library work need not await completion of this contract. Reuse common source/test vectors as their profiles become available.
