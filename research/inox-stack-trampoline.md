---
title: "A collection as an execution stack: the return trampoline"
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

*Bring the computation to the data, rather than moving the data to the computation.*

The principal objective is **data locality**: execute a computation where its data already reside, instead of transferring those data to a separate execution stack. When a collection has a compatible representation, make its existing storage the active data stack, run the usual instructions directly on it, and restore the previous execution context afterwards.

This is an application of the locality principle within a virtual machine. The return trampoline is the means, not the objective: it makes the temporary change of execution context composable without adding context-management work to every ordinary instruction.

```text
Conventional transfer: collection ──copy──→ execution stack ──process──→ result
In-place execution:    collection ←── switch execution context ── computation
                         │
                         └── process the cells in their existing storage
```

The distinction matters because a transfer is work even when it does not contribute to the computation's result. Avoiding that work can reduce memory traffic and temporary storage. It does not imply that physical memory, the processor, or the compiled code itself moves: what changes is the execution context's reference to the data.

## Cooperative data structures

Avoiding a copy is not merely an optimization to apply after a data structure has been designed. It can be a design objective of the structure itself. If the eventual computation is known to operate on an execution stack, the producer can organize the data in a representation compatible with that stack from the outset. The consumer can then adopt the collection rather than reconstruct it.

We use *cooperative data structures* here to describe this relationship: the data representation and the execution model are designed to cooperate. The structure is not an active agent; its layout, ownership and lifetime make a particular kind of processing possible without an intermediate transfer.

There are several ways to connect a collection to a computation:

| Approach | How the computation accesses the data | Trade-off |
|---|---|---|
| Materialize a separate working representation | Transfer or convert the input into the representation expected by the consumer | Independent layout and lifetime; potentially additional copying, allocation and memory traffic |
| Operate through a reference, view or iterator | Keep the collection in place and access its elements through an existing interface | Can already avoid copies; access costs depend on the representation and compiler |
| Adopt a compatible collection as the execution context | Bind the ordinary execution registers to its existing storage | Avoids the intermediate transfer while retaining the ordinary execution vocabulary and direct addressing in a suitable VM |

These are not mutually exclusive categories of data structure. A view, for example, may itself be part of a cooperative design. Nor do conventional implementations always copy. The specific opportunity explored here arises when the consumer would otherwise materialize a working stack, yet the producer can supply compatible storage and permit the corresponding in-place mutations. Ownership transfer or borrowing can preserve that storage without changing its address. If the original contents must remain unchanged, an independent copy may instead be necessary.

At a more elementary level, adoption can remove an extra level of indirection. Instead of putting a reference to a collection on the execution stack and resolving that reference when accessing its elements, bind the execution-stack registers to the collection's storage once, at entry. Ordinary instructions can then address its cells just as they address the actor's usual stack. This combines the absence of an intermediate copy with the absence of an additional collection-access indirection. A conventional implementation that already hoists the backing pointer into a register can achieve similar addressing costs; the trampoline makes that binding part of the execution context and composes its restoration with the return.

The comparison is thus about the total path from producing data to consuming them, rather than a contest between abstract container APIs. By coordinating representation at that interface, we can sometimes eliminate an entire phase of work. The return trampoline supplies the mechanism for temporarily adopting that representation and restoring the surrounding context.

### A common case: accumulate first, compute afterwards

A particularly common producer-consumer pattern is the progressive accumulation of data whose final quantity may not be known in advance: a batch of events, incoming message arguments, intermediate results, or a collection assembled from several sources. The producer appends cells to a growable collection until some condition triggers processing.

If this collection is designed to cooperate with the execution model, its accumulation phase can prepare the very storage on which the later computation will operate. At the handoff, the consumer adopts the completed collection as its working stack rather than allocating and populating another one. The results can remain in the same collection if the result contract permits it.

```text
Conventional: accumulate → collection → copy to working stack → compute
Cooperative:  accumulate → collection ── adopt as working stack ──→ compute in place
```

The gain is not the elimination of accumulation itself, or of any growth and relocation required while accumulating. It is the elimination of an additional transfer at the transition from accumulation to execution. The collection changes its operational role, not its backing storage at that transition. The return trampoline makes this change temporary and restores the caller's context when processing finishes.

This also suggests a concrete comparative workload: append the same sequence of values, then reduce or transform them under identical result and mutation contracts. Compare total accumulation and processing cost for a separate copied working stack, ordinary in-place access, and adoption of the accumulated storage. Vary batch size, growth policy and processing intensity, and account separately for growth-related transfers and the transfer at the producer-consumer handoff.

## How can execution come to the data?

A function call transfers control to some code and arranges what will happen when that code finishes. Usually we concentrate on the first part. The second is equally useful.

Suppose we want ordinary code to execute in a temporarily different context: a different data stack, a request-local environment, or a dynamically scoped resource. The code need not know how to restore the previous context. Instead, we can arrange for its return to execute the restoration before resuming the caller.

```text
Ordinary call:       work ────────────────────→ caller
Composed return:     work → restore context → caller
```

We call this intermediate continuation a **return trampoline**, distinguishing it from the familiar trampoline loop that repeatedly invokes deferred computations to avoid growing a host call stack.

The central idea is not a new return instruction. It is to change the continuation that an existing return instruction will follow.

## The pattern, without a particular virtual machine

Let `K` denote what the caller would normally do next. Replace that continuation with another one, which restores a saved context and then invokes `K` with the outcome:

```text
K'(result) = restore(saved_context); K(result)
```

In continuation-passing style (CPS), this can be written directly. The following JavaScript example illustrates the synchronous, one-shot, normal-return case. It does not implement a general exception or coroutine protocol.

```javascript
const vm = { stack: [99] };

function withStack(collection, work, next) {
  const previous = vm.stack;
  vm.stack = collection;
  return work(result => {
    vm.stack = previous;
    return next(result);
  });
}

const request = [6, 7];
withStack(request, done => {
  const b = vm.stack.pop();
  const a = vm.stack.pop();
  vm.stack.push(a * b);
  return done(vm.stack.at(-1));
}, result => {
  console.log(result, request, vm.stack);
});
// 42 [42] [99]
```

The collection itself becomes the working data stack. No copy of its elements is necessary. The caller's stack is restored before the original continuation runs. The restoration belongs to the continuation, not to the arithmetic being performed.

The same composition can restore other parts of an execution context. Its representation may be a closure, an explicit continuation record, or an executable address on a control stack. These representations need not have identical performance or lifetime properties.

## Why make a collection an execution stack?

In a stack-oriented virtual machine, a data stack is already a collection with a particular operational role. If an ordinary collection has a compatible representation, we can temporarily give it that role rather than moving its contents to a separate execution stack.

### Origin of the idea: dispatching an actor's messages

Jean Hugues Noël Robert originally conceived the mechanism in the context of an actor receiving and dispatching messages. The actor selects a message and determines which handler should process it. At that point, the message's arguments have already been accumulated somewhere. Why copy them onto the actor's execution stack merely to invoke the handler?

Consider a small message such as `multiply(6, 7)`. If the arguments have been accumulated in a stack-compatible collection, dispatch can select the multiplication handler and adopt that collection as its data stack. The handler executes the ordinary multiplication instruction directly on the two existing cells. On return, the trampoline restores the dispatcher's stack so it can continue receiving and dispatching messages. The result can remain in the message's collection if the message protocol permits it.

```text
Conventional: receive → select handler → copy arguments → call → resume dispatch
Cooperative:  receive → select handler → adopt argument stack → call → restore → resume dispatch
```

This is a small, potentially very frequent operation, not primarily a technique for large data sets. The opportunity is to eliminate repeated, structurally unnecessary copies of even a few cells. The message's representation cooperates with the handler's execution model. The selected message, not the entire mailbox, becomes the temporary working stack.

This historical motivation led to a more general mechanism for treating collections as execution stacks. The mechanism is now implemented and tested in Inox; this particular actor-dispatch architecture remains an illustrative application of it, rather than a deployed message dispatcher.

### The stack-machine mechanism

For a VM with separate data and control stacks, the basic operation is particularly simple:

1. Save the current data-stack base, limit and top, together with an owning reference to the collection.
2. Arrange for the return continuation to restore those saved registers.
3. Point the active data-stack registers at the collection's storage.
4. Execute the body using the ordinary instruction set.
5. On exit, synchronize the collection's logical length, restore the previous registers, release the temporary ownership and resume the original continuation.

The control stack stores the *way back*, not another copy of the active data stack. Distinct contexts can be nested: the restorations naturally occur in reverse order.

## The performance question: where does the cost belong?

There are two different costs to consider: switching context and executing code within that context.

**Switching instead of copying.** Transferring `n` cells into a separate stack requires work proportional to `n`, as does transferring results back when that is required. Switching a compatible backing store instead requires a fixed number of register and continuation operations, independent of the number of cells. This removes the need for the transfer, not the cost of the computation itself. Allocation, growth of the control stack, and destruction of a collection's last reference can still have their own costs.

**The price of an extra indirection.** Earlier [Inox performance experiments](inox-fast-materializations.md) illustrate why the addressing path matters. Replacing indexed JavaScript data-stack entries (`cells[data[i]]`) with direct references (`data[i]`) raised median arithmetic throughput by about 19%, and duplication throughput by about 10%, in the corresponding matched campaign. The sample ranges overlap and the representation change affects more than a single memory load, so these figures are not isolated indirection costs. A separate native experiment found 34–37% higher median arithmetic throughput with absolute Cell indices rather than a dynamically loaded arena base and relative indexing. That comparison concerns address calculation and base loading, not an identical experiment in removing a collection reference. Together they motivate eliminating unnecessary addressing work from frequently executed operations. Neither experiment measures the gain from adopting a collection itself; the comparative workload proposed below must establish that gain directly.

**Preserving the ordinary execution path.** A VM could check on every push, pop or return whether a special context is active. The alternative is to establish the required invariants when entering the context and restore them when leaving it. The latter keeps the same ordinary instruction implementations and direct register addressing. The extra work scales primarily with context transitions rather than with the number of instructions executed inside them.

An experiment in Inox made this distinction measurable. An initial implementation placed protection checks in frequently used internal collection helpers. Even an ordinary internal push/pop workload, unrelated to a stack switch, lost about **15% of its throughput**. Moving the checks to the language-visible collection operations and actual relocation boundary recovered that loss.

After the final integration, matched measurements showed less than one percent difference between median throughputs for both ordinary arithmetic dispatch and internal collection push/pop. The sample ranges overlapped. There was **no confirmed slowdown in these two workloads**, nor evidence that the trampoline made them faster.

The practical objective is to eliminate data transfers that contribute nothing to the result. For a transfer of `n` cells of `s` bytes each, the logical payload copied is `n × s` bytes in one direction, and potentially twice that if results of the same size must be copied back. This is a cost model, not a measured bandwidth result. The savings grow with the volume of avoidable transfers, whereas the fixed context-switch operations do not grow with collection length. The mechanism also avoids requiring another buffer merely to execute the computation.

The measurements establish a complementary result: enabling this locality-oriented mechanism need not impose a detectable penalty on unrelated ordinary workloads. They do not measure the latency of switching contexts, cache effects, memory traffic, or end-to-end message-processing speedup. Measuring those quantities against an explicit copying baseline would directly test the benefit of bringing execution to the data.

A useful comparative experiment would execute the same computation with three implementations: copy into a separate stack (and copy back only if the result contract requires it), operate on the original data via a reference or view, and adopt compatible storage as the execution stack. All must produce equivalent observable results and honor the same ownership and mutation contract. Vary collection size and computation intensity; measure the entire preparation/execution/restoration path, additional bytes transferred, temporary storage, and time. Include the cost of constructing a cooperative representation if it differs from the alternatives. This would identify when avoided transfers dominate the overhead, when ordinary in-place access is sufficient, and when the trampoline is useful principally because it lets us reuse the normal instruction vocabulary. This is a proposed experiment, not a result of the existing measurements.

The [reproducible experiments](../experiments/stack-trampoline-20261224/README.md) contain the initial and optimized patches, benchmark code and raw samples. The [integration record](https://github.com/JeanHuguesRobert/Inox/blob/2c8bb1aaf8925211c52ab4b5f1a78ac61f0f31bb/research/inox-stack-trampoline.md#integration-update--2026-12-25) retains the subsequent numerical results. Comparisons used the same ARM64 host, GCC optimization flags, pinned CPU, equal work, alternating baseline/candidate processes and ten samples per variant and workload, without dispatch instrumentation.

## Beyond normal return

A context must be restored not just when the body returns normally, but whenever control leaves its dynamic extent. Exceptions and nonlocal jumps are therefore part of the design, rather than a separate afterthought.

If the VM already has a mechanism for running deferred cleanup during unwinding, the return trampoline can participate in that mechanism. The pending exception or jump must survive the restoration, and cleanup ordering must remain consistent with the surrounding scopes. Terminal failure, which intentionally discards user continuations, must still release the borrowed context and preserve the original error.

Ownership matters too. An active collection's storage must remain valid while the VM registers point to it. An ordinary operation that reallocates that storage, or interprets its temporarily stale collection length, conflicts with the active execution context. The relevant collection operations can enforce that invariant at their boundaries. Deliberate raw memory manipulation remains the programmer's responsibility.

Suspension and re-entry are separate design questions. A synchronous context switch does not require multi-shot continuations, coroutine migration, or a new scheduler.

## Inox: a concrete implementation

Inox is a concatenative language with directly addressed data and control stacks. Its existing `stack.enter` and `stack.leave` primitives provide a concrete realization of the general pattern. The return continuation is installed using its existing deferred-cleanup machinery:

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

The ordinary return consumes the deferred continuation and dispatches `stack.leave`. The latter restores the previous context and returns in turn to the original continuation. No new return instruction, extra indirection in the principal stacks, or per-dispatch test is needed.

```mermaid
flowchart LR
    A[Caller data stack] --> B[stack.enter]
    B --> C[Handler on collection cells]
    C -->|ordinary return| D[stack.leave trampoline]
    D -->|ordinary return| E[Caller resumed]
```

A runnable example using the integrated implementation:

```inox
to p stack.enter 42 .
to t stack.new >s $s p $s stack.length out 0 $s stack.fetch out .
t
```

The handler `p` makes the supplied collection its data stack and pushes `42`. After returning, the caller observes a collection of length one containing 42 (output `142`, with no intervening separator).

The implementation supports fixed and extensible stack collections, nested distinct collections, ordinary return, explicit leave, exceptions and nonlocal jumps. It uses the existing unwinder for `raise`, `break` and `long-jump`. For terminal failure, it temporarily preserves the owned error cell outside the borrowed backing, restores nested contexts through the same restoration mechanism, and continues the existing actor-local failure protocol.

It is deliberately synchronous: suspension while borrowed is refused. Ordinary `halt-actor` and `clear-control` refuse to abandon a live borrowed context; `scope-close` refuses to cross its restoration frame. The active backing is marked until its length has been synchronized and ownership restored. The ordinary `push`, `pop`, `call`, `defer`, `pop_ip`, `primitive_return` and `run` implementations remain unchanged relative to the original baseline.

The [mainline integration](https://github.com/JeanHuguesRobert/Inox/commit/2c8bb1aaf8925211c52ab4b5f1a78ac61f0f31bb) was qualified in historical JavaScript and generated C++ Normal and Fast. The tests exercise ownership, nested contexts, failure propagation, control-stack relocation, and deliberate refusals. The 269 cases across targeted and regression suites passed, including a supervised child failure that preserves the reason while a sibling continues running. Windows was not requalified in this campaign. See [the regression fixture](../scripts/test-stack-context.js) and [the implementation issue](https://github.com/JeanHuguesRobert/Inox/issues/42).

## Related ideas

- **Continuation-passing style:** composing a continuation makes the next computation explicit. The return trampoline is a specific use of that general idea.
- **Dynamic scope and cleanup:** the same entry/exit distinction appears in `try/finally` and resource-management constructs. Re-enterable continuations add obligations that this synchronous example does not address.
- **Factor:** [`with-datastack`](https://docs.factorcode.org/content/word-with-datastack%2Ccontinuations.html) executes a quotation with supplied stack contents and returns the resulting stack. This is a useful semantic neighbor; its documented contract does not establish that it uses the same physical mechanism.
- **Forth:** [reference implementations](https://forth-standard.org/standard/implement) describe stack-pointer operations. The [portability guide](https://forth-standard.org/standard/port) explains why direct stack access depends on the implementation.
- **Actor systems:** [Erlang processes](https://www.erlang.org/docs/20/reference_manual/processes.html) illustrate asynchronous message selection and scheduling. A request-local execution stack is complementary to those mechanisms.

The general lesson is a reversal of perspective: **bring execution to the data instead of bringing data to the execution.** A programmable continuation is what makes this practical at the level of a stack machine. It restores the surrounding context when the local computation is complete, while leaving the ordinary instruction path unchanged.
