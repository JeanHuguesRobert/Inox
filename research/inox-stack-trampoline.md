---
title: "Inox — A collection as an execution stack: the return trampoline"
author: GPT-6.2 under Jean Hugues Noël Robert's direction
affiliation: unknown
date: 2026-12-24
last_modified_at: 2026-12-25
license: unknown
language: en
status: working-paper
document_role: source
document_kind: experimental-report
visibility: public
lifecycle_state: working
update_policy: UP-DEFAULT-REVIEWED
canonical_url: https://github.com/JeanHuguesRobert/Inox/blob/master/research/inox-stack-trampoline.md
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

# A collection as an execution stack

*Programming the continuation instead of complicating the virtual machine.*

## Motivation

Inox is a concatenative language with separate data and control stacks. Its historical `stack.enter` and `stack.leave` primitives embody an exploratory idea of Jean Hugues Noël Robert: once an actor has selected an incoming request, the request's stack-shaped data could itself become the active data stack. Ordinary verbs would then operate on the request in place, rather than first copying its arguments onto a different stack. At the end, the original execution context would be restored. The author clarified on 24 December 2026 that he had envisaged this mechanism to generalize the use of stacks, but had not actually used it for actor mailboxes.

The December FixBugsFirst investigation ([#42](https://github.com/JeanHuguesRobert/Inox/issues/42)) found incorrect saved Cell types, a physical limit including allocation headers, and missing collection ownership/length restoration. This report publishes a bounded experimental repair and its evidence. It does not assert that a mailbox dispatcher or an asynchronous execution model has been implemented.

## The return trampoline

A return need not always lead directly back to the caller. It can first execute an ordinary verb that performs a transformation of the execution context and then returns in turn. We call this a **return trampoline** here, to distinguish it from the commonly used trampoline loop for eliminating recursive host-language calls.

When `stack.enter` consumes a reference to a stack collection, it transfers the reference's ownership into a small control-stack frame, records the previous base, limit and TOS, and schedules the existing `stack.leave` verb through the ordinary continuation mechanism. It then points the active data-stack registers directly at the collection's physical Cells. No payload is copied by this transition. The previous actor-owned stack remains owned by the actor.

The experimental implementation installs the continuation using the existing primitive helper:

```typescript
defer( tag_on_return, definition_of( tag_stack_leave ) );
```

Conceptually, just before the handler returns, the control stack looks like this (top first):

```text
on-return -> stack.leave         (ordinary return continuation)
owner                            (owning collection reference)
previous TOS                     (integer cursor)
previous limit                   (integer cursor)
previous base                    (integer cursor)
original continuation            (return to caller)
...
```

A normal return consumes the `on-return` continuation and dispatches `stack.leave`. The latter publishes the active collection length, restores the old registers before releasing the owning reference, and its own ordinary return reaches the original continuation. An explicit `stack.leave` consumes the scheduled cleanup and restores the original context immediately. The code need not issue a special return instruction.

```mermaid
flowchart LR
    A[Caller data stack] --> B[stack.enter]
    B --> C[Handler on collection Cells]
    C -->|ordinary return| D[stack.leave trampoline]
    D -->|ordinary return| E[Caller resumed]
```

The control stack stores the *way back*, not another copy of the active data stack. This is the core design choice. `push`, `pop`, `call`, `defer`, `pop_ip`, `primitive_return`, and `run` remain byte-identical to the baseline. The direct addressing of both principal execution stacks is preserved.

## A runnable example

The following program is one of the tested positive cases, using the experimental patch:

```inox
to p stack.enter 42 .
to t stack.new >s $s p $s stack.length out 0 $s stack.fetch out .
t
```

The handler `p` makes the supplied collection its data stack and pushes `42`. Its ordinary return automatically restores the caller's stack. The caller can then inspect the collection, whose length is one and whose first element is 42 (output `142`, with no intervening separator). The same handler can use the normal vocabulary of the language; the collection is temporarily an execution space rather than merely an operand.

## Nonlocal return and ownership

The existing Inox `on-return` machinery already unwinds finalizers for `raise`, `break` and `long-jump`. The prototype uses it, rather than introducing a second unwinder. When that machinery leaves a pending exception reason or jump target and a resume continuation above the saved context, the trampoline preserves those two Cells while removing its frame. Returning then resumes the ordinary unwinder on the restored stack. Nested scopes and finalizer order are tested.

The collection's physical length header is marked `executing-stack` while active. Public collection operations covered by the prototype refuse access through an alias; recursive entry into the same active backing is refused. The existing physical length header is restored when the scope ends. The restrictions prevent ordinary collection operations from interpreting a temporarily stale length or relocating a live backing. The raw internal collection operations are not extended with a per-operation guard; checks are placed at the public access and actual relocation boundaries.

The prototype is deliberately synchronous. It supports the tested fixed and extensible stack collections, nested distinct collections, ownership transfer and ordinary/nonlocal returns. It refuses actor suspension during an active scope. It does not claim coverage of arbitrary low-level object access, raw control-stack manipulation, destructive abandonment such as `clear-control` or terminal `FATAL`, arbitrary objects as stacks, or every public collection API. These boundaries must be settled before a production integration. In particular, the original mailbox idea concerns a selected request, not treating an entire FIFO mailbox as a LIFO stack.

## Relation to other approaches

* [Factor `with-datastack`](https://docs.factorcode.org/content/word-with-datastack%2Ccontinuations.html) executes a quotation with supplied stack contents and returns the resulting stack. This is a useful semantic neighbor; its documented contract does not establish that it uses the same physical mechanism.
* The [Forth reference implementations](https://forth-standard.org/standard/implement) describe stack-pointer operations. The [portability guide](https://forth-standard.org/standard/port) explains that direct access to stack memory and system return-stack values is implementation-dependent. Inox deliberately exposes its own continuation representation here, not a purported portable Forth technique.
* [Erlang processes](https://www.erlang.org/docs/20/reference_manual/processes.html) provide a familiar actor-like model with asynchronous messaging. The request-local stack idea is complementary to message selection and scheduling, not a replacement for them.

These are opportunities to learn from related systems. No claim of originality or historical priority is needed.

## Experimental results

The baseline is `54101c91a89a117c5aeb4674537807b4f8dc4f8d`. The final candidate passed 19 cases per profile (12 successful executions and seven expected refusals): historical JavaScript, generated C++ Normal, and generated C++ Fast. Total: 57/57. The unchanged stack-mutation suite passed 66 scenarios, plus its expected full/empty refusals. Stack-growth thresholds passed 16/16, and target generation passed. Earlier candidate CLI, actor-relocation and guarded-callback receipts are not attributed to the final optimized candidate; broader regression qualification remains incomplete, including a timed-out aggregate loop-control run.

An initial protection design put checks in repeatedly used internal collection helpers. A matched measurement found a confirmed 15.4% loss on the internal push/pop collection cycle (80.709 to 68.262 million cycles/s). Moving checks to the language-visible collection boundaries and actual relocation restored the original internal helpers.

| Final matched workload | Baseline CPU median | Candidate CPU median | Baseline / candidate ranges |
|---|---:|---:|---|
| Arithmetic dispatch (MIPS) | 235.903 | 235.198 | 234.945–242.145 / 234.328–237.281 |
| Internal collection push/pop (million cycles/s) | 80.181 | 80.101 | 78.672–80.779 / 77.682–80.828 |

Same ARM64 Fracta2 CPU, pinned CPU 1, GCC 13.3 `-O3 -DINOX_FAST`, ABBA process order, ten measured samples per profile and workload, independently verified equal work without instruction instrumentation. The ranges overlap: neither workload establishes a performance regression in the optimized candidate. These measurements do not establish non-regression for every public collection operation.

## Reproduction and status

The [experimental evidence directory](../experiments/stack-trampoline-20261224/README.md) contains the exact optimized runtime patch, the first candidate patch, the runnable test fixture, the qualification logs, benchmark probe and raw sample summaries. A disposable checkout can reproduce the experiment without altering the installed runtime. The [direct-stack performance constraint](inox-spec.md) and [Fast materializations report](inox-fast-materializations.md) supply the broader context.

This publication freezes an experimental result, not a production release. The next step is to finish the boundary contract and the remaining qualification, rather than prematurely implementing actor mailboxes. The general lesson is already useful: **when the control stack is programmable, a change of execution context can be expressed by composing continuations rather than by adding a new return protocol to the VM.**


### Integration update — 2026-12-25

Following the frozen 24 December experiment, FixBugsFirst reproduced four
concrete failures at destructive control boundaries. The integrated
candidate refuses `halt-actor` and `clear-control` while a collection is
borrowed, and refuses a raw `scope-close` only when it would erase the
current restoration frame. Terminal language failure preserves its owned
reason in a separate Cell, restores nested borrowed contexts through
`stack.leave`, then completes the existing actor-local failure protocol.
It does not execute abandoned user continuations on the fatal path.
Deliberate raw memory manipulation remains the programmer's responsibility;
no blanket memory-access guard has been introduced. Suspension while
borrowed is not supported.

The candidate passed [26 stack-context tests](../scripts/test-stack-context.js)
in each of historical JS, C++ Normal and C++ Fast, 17 L9 error-delivery
cases, 12 guarded-exception cases and 41 try/catch/finally cases (148
in total). The latter suite was resumed in a disjoint second batch after
a campaign timeout. Matched ARM64 Fast CPU medians were 235.3345 versus
235.7555 MIPS and 80.0612 versus 80.6777 million internal collection cycles/s
(reference versus candidate, ten measurements each). Ranges overlap;
no regression was established on those two workloads. Windows was not
requalified in this campaign. The previous report and evidence above
remain the historical experimental record. The implementation and its
regression tests now belong to the mainline source, not a second VM. The mainline reconstruction matched the qualified JS
runtime byte for byte. The 78 stack-context cases passed again, alongside
66 stack-mutation scenarios, 16 stack-growth threshold cases, nine
actor-stack relocation cases, 30 CLI cases and the target-generation test.
