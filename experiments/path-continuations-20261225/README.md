# Continuation-driven paths — experimental candidate

2026-12-25 — GPT-6.2 under Jean Hugues Noël Robert's direction.
Baseline: `067a9708c2fbca6e9b7e4fd2a12235f515615619`.

The Principal identified the hard-coded run-time traversal in
`primitive_run_at_method` as the obstacle to programmable path traversal
and backtracking. Ranges are paths to locations that may be bound or free;
they should not be reduced to stand-alone logical variable objects.
This experiment tests the control mechanism on the existing @method path
protocol, **not** a new representation of Range data.

## Candidate

The compiler and runner are unchanged. The entry primitive schedules
pending selectors in reverse order, transferring each selector Cell and
placing a normal continuation above it on the control stack. It retains
the original caller IP. No target is traversed during scheduling.
An ordinary return enters the first step; each step consumes the selector
at CSP, resolves one member and transfers to the next continuation.
The final continuation restores the caller IP and dispatches the method.
A path containing only a method selector keeps a direct fast path.

A step can be replaced in Inox itself:

```inox
to path.step control> object.@ .
```

The existing control-stack relocation mechanism reserves room once before
scheduling. There is no third physical stack and no new dispatch rule.
The native step uses pop_ip (the ordinary return mechanism) for its
tail transfer. The optimized candidate transfers known-empty control
slots with raw_move_cell. The remaining setup loop does **not** traverse
the object graph; eliminating the transfer of selector Cells by compiling
the path directly is a distinct possible optimization.

## Proof of replay

The test captures the two Cells of a terminal continuation (method tag
and method-dispatch IP), saves them as ordinary local values and
reinstalls them with an ordinary verb:

```inox
to replay-path-tail >control >control return .
```

The same captured suffix executes on 1, 2 and 3, producing `234|1|0`.
When the second application raises, the outer catch consumes the
exception and the third replay succeeds: `2reject4|1|0`.
The suffix is terminal (one method), not a general capture of arbitrary
multi-step continuations. The test-specific global redefinition of
path.step is intentionally confined to an isolated test process; a first
attempt to combine that unconditional override with the general search
library failed, so the final proof explicitly enumerates three
alternatives. A general branch resolver, location ownership, reversible
bindings and general suffix capture remain to be designed.

All four new tests pass in JS Normal/Fast and native ARM64 Normal/Fast.
A 55-selector path exercises control-stack reservation and relocation.
Existing method protocol, logical-control and stack-context tests pass.
See qualification.log.

## Measurements

Native C++ on Fracta2, ARM64, GCC 13.3, -O2 -DINOX_FAST, same CPU
affinity (CPU 1), no dispatch instrumentation. The isolated native
probe checks the result and both stack boundaries, and reports CPU time
per call including selector preparation and method execution, excluding
bootstrap. Eight samples per variant (ABBA process order, four timed
samples per process, one warmup). The end-to-end CLI measures 30,000
calls with full bootstrap and ordinary Inox control and method dispatch;
four samples per variant in two ABBA blocks.

| Member selectors | Baseline ns/call | Candidate ns/call | Relative CPU time |
| ---: | ---: | ---: | ---: |
| 0 | 44.19 | 43.14 | -2.39% |
| 1 | 60.46 | 77.98 | +28.97% |
| 4 | 100.62 | 142.22 | +41.34% |
| 8 | 163.16 | 237.79 | +45.74% |

The isolated cost is real (approximately 18, 42 and 75 ns extra);
the end-to-end medians are within 0.5%, including the unrelated
arithmetic workload. The latter does not establish equality of
isolated path costs. See performance.json for raw samples and sources.

**Disposition:** the candidate is qualified semantically for the tested
scope, but the default runtime remains unchanged pending the Principal's
decision about the isolated traversal cost. The Principal anticipated a
possible overhead to gain backtracking; the measured magnitude is now
available for that decision. No code was deployed. The candidate is
preserved as an executable patch, not merely a proposal.

## Mainline opt-in (26 December 2026)

Following the Principal's Super Agile decision, the C++ version of this
candidate is now integrated in the canonical source under
`INOX_EXPERIMENTAL_PATH_CONTINUATIONS` (default 0). The default and
TypeScript implementations are unchanged. The historical patch below
remains the record of the original experiment; it is not the current
installation procedure. See the [build instructions](../../README.md#super-agile-experimental-native-features-26-december-2026).
Run `npm run test:native-experimental-features` after building the
TypeScript extractor. The original measurements qualify their recorded
revision, not every subsequent build.

## Reproduce the historical experiment

From a clean checkout of the baseline or this experiment's publication,
apply the patch (the touched runtime files must still match the baseline):

```sh
git apply experiments/path-continuations-20261225/candidate.patch
npm run build
npm run test:path-continuations
node scripts/test-path-continuations.js --fast
node scripts/test-method-protocol.js
```

Generate each native target from its corresponding source and JS build
using `--build-targets` in a disposable directory with lib/ and builds/.
Compile the generated C++ with `g++ -std=c++17 -O2` and with
`-DINOX_FAST` for the Fast variant. Run
`node scripts/test-path-continuations.js --native /path/to/executable`.
For the isolated probe, insert path-probe.cpp.inc at the opening of
native_cli_run in both generated C++ files before compiling. Then run
probe-bench.py with the baseline and candidate probe executables;
bench.py takes the ordinary native Fast executables (without probe
injection), both run from the Inox checkout.
