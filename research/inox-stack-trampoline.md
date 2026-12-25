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

Consider a small collection of values accumulated by one piece of code and subsequently processed by another. Can we arrange for the collection itself to become the consumer's working stack, rather than copying its contents or repeatedly accessing them through an additional reference?

This article describes a reusable design pattern: **temporary adoption of a data representation as an execution context**, with restoration composed into the return path. It applies wherever the data producer and consumer can cooperate on representation and ownership. A stack-oriented interpreter is one particularly simple implementation, not a prerequisite.

## Motivation: a small operation, repeated often

The idea originated in Jean Hugues Noël Robert's work on actors receiving and dispatching messages. Once an actor has selected a message and its handler, the message's arguments already exist somewhere. Why move them onto another stack merely to execute that handler?

Imagine a message `multiply(6, 7)`. Its two arguments are accumulated in a collection. Dispatch selects the multiplication handler, which consumes two operands and produces one result. If the collection already has the right layout, the handler could use those two cells directly. On return, the dispatcher resumes its previous context. The result can remain in the collection.

```text
Copy:       receive → accumulate → copy to working stack → execute → return
Adopt:      receive → accumulate → bind working stack    → execute → restore
```

This is about the elementary cost of dispatch, not primarily about large data sets. The same issue arises when accumulating a few optional arguments, the operands of an expression, or intermediate values for a reduction. Small avoidable costs matter when incurred millions of times.

## Cooperative data structures

A data structure can be designed to cooperate with its eventual processing: its layout, ownership and available capacity make it suitable not just for storing values, but for acting as a working representation. The eventual operation need not be known when accumulation begins; its representation can be agreed upon independently.

The general alternatives are:

| Strategy | Data access | Consequence |
|---|---|---|
| Materialize a working representation | Copy or convert the input | Additional transfer and possibly allocation; independent storage |
| Access through a reference or view | Operate on the original storage | No required copy; access may involve additional addressing |
| Adopt the working representation | Bind execution cursors directly to the existing storage | No intermediate copy; ordinary operations use their normal addressing path |

An optimizing implementation of the second strategy may already achieve the third strategy's addressing costs by holding the backing pointer in a register. The distinction is that adoption explicitly makes the binding part of the execution context and lets existing operations use it without specialized collection-access code.

This is a form of representation co-design. During accumulation, the storage plays the role of a collection. During processing, the same storage plays the role of an execution stack. There is a change of role, not a transfer at that boundary. Growth and relocation during accumulation remain possible.

## The reusable pattern

Separate the active execution context from the storage that supplies its operands. For a stack, the context can be as small as a base pointer, a top cursor and a limit. The consumer's ordinary operations refer to these active cursors.

At the transition from accumulation to processing:

1. Save the active context and retain the collection's storage for the duration of the operation.
2. Install a restoration action in the return path.
3. Bind the active cursors to the collection's storage and current length.
4. Execute the ordinary operation, without transferring its operands.
5. Publish the resulting length, restore the former context and resume the caller.

The restoration action is a *return trampoline*: an intermediate continuation that performs the context transition and then returns in turn. This use of the term is distinct from a trampoline loop for eliminating recursive host-language calls.

If `K` is the original continuation, the composed return is simply:

```text
K'(result) = restore(saved_context); K(result)
```

```mermaid
flowchart LR
    A[Caller context] --> B[Bind accumulated storage]
    B --> C[Ordinary operation]
    C --> D[Restore caller context]
    D --> E[Original continuation]
```

A runtime with programmable return addresses can implement this by inserting a restoration frame into its existing control stack. A continuation-passing program can use a closure. A language with scoped cleanup can use an ordinary scope guard. The representation of the continuation is not the essence of the technique.

## A self-contained C++ example

The following example uses a fixed-capacity buffer to keep the mechanism visible. The buffer may be filled incrementally before dispatch. The execution context is a small cursor, and `multiply` is an ordinary operation on that cursor. It does not know whether the underlying storage belongs to the usual stack or to an accumulated collection.

```cpp
#include <array>
#include <cassert>
#include <cstddef>
#include <iostream>

struct Buffer {
    std::array<int, 8> cells{};
    std::size_t used = 0;

    void append(int value) {
        assert(used < cells.size());
        cells[used++] = value;
    }
};

struct Cursor {
    int* base;
    std::size_t top;
    std::size_t capacity;
};

void multiply(Cursor& s) {
    assert(s.top >= 2);
    s.base[s.top - 2] *= s.base[s.top - 1];
    --s.top;
}

template<class Operation>
void on_buffer(Cursor& active, Buffer& input, Operation operation) {
    struct Restore {
        Cursor& active;
        Buffer& input;
        Cursor previous;
        ~Restore() {
            input.used = active.top;
            active = previous;
        }
    } restore{active, input, active};

    active = {input.cells.data(), input.used, input.cells.size()};
    operation(active);
}

int main() {
    Buffer ordinary;
    ordinary.append(99);
    Cursor active{ordinary.cells.data(), ordinary.used,
                  ordinary.cells.size()};

    Buffer arguments;
    arguments.append(6);
    arguments.append(7);
    const auto* original_storage = arguments.cells.data();

    on_buffer(active, arguments, multiply);

    assert(arguments.cells.data() == original_storage);
    assert(arguments.used == 1 && arguments.cells[0] == 42);
    assert(active.base == ordinary.cells.data() && active.top == 1);
    std::cout << arguments.cells[0] << ' ' << active.base[0] << '\n';
    // 42 99
}
```

The scope guard is the host-language equivalent of the restoration continuation. It also runs during C++ exception unwinding. There is no payload copy when entering or leaving the scope, no new allocation for a work buffer, and no special case in `multiply`. The same mechanism works for any operation obeying the cursor contract. The cursor is an explicit object here, not a claim about how a compiler will allocate physical CPU registers.

For nested adoption, use the same operation recursively on distinct buffers; restoration occurs in reverse order. A growable collection can be used instead of the fixed array if its backing storage remains valid throughout the adopted interval. An interpreter can retain its existing stack-growth machinery if that machinery is compatible with the adopted representation.

## When to use it

The pattern is useful when all of the following hold:

- Values are already present in a representation compatible with ordinary execution operations, or can be accumulated in that representation without a larger overall cost.
- The operation is allowed to consume or modify those values, or is read-only. The storage and its lifetime are available to the consumer.
- There is a meaningful cost to copying or repeatedly resolving an extra layer of addressing, and a way to restore the previous context at the chosen execution boundary.

The smallest use cases are often the clearest: invocation from accumulated arguments, evaluation of a small operand sequence, reduction of a few values, or dispatch of a message. The pattern is equally applicable to a register-window-like working representation or a cursor-based evaluator when its normal access model is compatible. It need not involve an actor, a particular instruction set, or a full virtual machine.

A view or ordinary pointer may already be sufficient; in that case, the additional context-switch abstraction is useful only if it enables reuse of existing operations. If a distinct representation is necessary, conversion may be the right choice. The technique does not require making arbitrary collections stack-compatible.

## What performance should we expect?

There are two distinct opportunities. First, copying `n` cells costs work proportional to `n`; binding a fixed set of cursors does not. Second, when a reference-based implementation resolves an additional indirection on each access, binding the backing storage once moves that cost to the entry boundary. A computation that repeatedly accesses its operands can benefit even if their number is small.

An elementary cost model, for equivalent computation, is:

```text
Copy:       accumulation + transfer + ordinary processing + result handling
Reference:  accumulation + ordinary processing + repeated addressing overhead
Adoption:   accumulation + binding + ordinary processing + restoration
```

These terms are costs to investigate, not universal overheads: an efficient view may have no repeated addressing penalty. If an extra transfer is necessary, the logical copied payload is `n × cell_size` bytes per direction. Additional memory traffic, ownership work and allocation depend on the implementation. Adoption can avoid that transfer; it does not eliminate the cost of accumulating or computing the values themselves.

The right comparative experiment is not a benchmark of maximum instruction throughput in isolation. Use the same accumulated values and the same result and mutation contract; compare copying, a good direct-view implementation, and adoption. Start with one to eight operands and many repeated invocations. Vary operand count, access count and computation intensity. Measure elapsed processing time per invocation, total throughput, temporary storage and copied bytes, including any differing accumulation costs. Identify the point where binding and restoration cost less than the transfers or repeated addressing they replace. This is a proposed benchmark, not a measured result yet.

## One implementation and its lessons

The pattern was implemented in [Inox](https://github.com/JeanHuguesRobert/Inox/commit/2c8bb1aaf8925211c52ab4b5f1a78ac61f0f31bb), a concatenative language with separate data and control stacks. Its `stack.enter` operation binds the active data-stack registers to a compatible collection and schedules `stack.leave` using the existing return mechanism. Ordinary push, pop, call and return implementations were left unchanged. The integrated mechanism also participates in exception unwinding and restores nested contexts; the illustrative actor dispatcher has not been implemented as such.

Three lessons emerged from the [experimental campaign](../experiments/stack-trampoline-20261224/README.md) and [earlier addressing experiments](inox-fast-materializations.md):

- A first design added checks to frequently used collection helpers and lost around 15% of internal push/pop throughput. Moving the checks to the actual context and relocation boundaries recovered that loss.
- The integrated mechanism showed no confirmed slowdown on ordinary arithmetic dispatch and internal push/pop workloads. This establishes that those workloads need not pay a detectable penalty for the new capability, not the speedup of adopting a collection.
- Earlier direct-reference versus indexed-stack experiments showed median arithmetic and duplication throughput differences of roughly 19% and 10% (overlapping ranges). Separate native addressing simplifications gave 34–37% higher median arithmetic throughput. These are representation and addressing comparisons, not isolated single-indirection latency measurements. They motivate keeping repeated addressing work out of hot paths.

The [implementation history and full qualification record](https://github.com/JeanHuguesRobert/Inox/blob/9f2d2649098c3ef782b4884f4067dae954dde749/research/inox-stack-trampoline.md) and the [regression fixture](../scripts/test-stack-context.js) provide the implementation details and evidence. The 269 counted regression cases passed across the integrated candidate's qualification suites. The experimental actor-dispatch benefit itself remains to be measured with the comparative workload above.

## Connections

[Factor's `with-datastack`](https://docs.factorcode.org/content/word-with-datastack%2Ccontinuations.html) is a semantic neighbor: run code with supplied stack contents and obtain the resulting stack. [Forth's stack-pointer operations](https://forth-standard.org/standard/port) offer another perspective on the direct representation of stacks. Continuation-passing style and scoped cleanup provide general ways to compose restoration. Actor message dispatch provides a motivation for applying these mechanisms at a frequently executed boundary.

The essential idea is not a new instruction, language or scheduling model. **Design the data so that the ordinary processing can adopt them, and arrange the way back once rather than repeatedly adapting their representation.**
