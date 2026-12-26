# Explicit loops and a fused counted branch — 2026-12-26

Fracta2 ARM64, CPU 1, same native Fast Cactus-enabled engine, GCC 13.3 -O2,
4 million iterations, six randomized rounds. Every sample checks its result.
Compilation and final output excluded. See bench.py and performance.json.

- Pretest: blocks 37.50 ns/iteration, flat 33.25 (-11.33%).
- Posttest: blocks 32.00, flat 30.00 (-6.25%).
- Counted loop with useful accumulator: blocks 64.875, flat 61.75,
  fused 35.125 (-45.86% versus blocks, -43.12% versus flat).

The fused branch decrements a positive integer in place and branches
if the result is nonzero. It leaves zero when finished. Explicitly
guard zero-trip use before entering the loop. The programmer chooses
this form; there is no pattern analysis or automatic rewriting.

Nonregression spot checks against 3da1ac6 (same compiler options, both
Cactus enabled): unchanged ordinary arithmetic loop 37.5 ns in both
engines, local-variable loop 81.125 versus 80.625 ns. Raw samples are
in nonregression.json. These are elapsed-time microbenchmarks, not
general throughput claims. Reproduction for the spot checks: use the
same env and taskset as bench.py, N=4000000, source
`to p 0 now >s while: { dup N < } do: { 1 + }; now $s - out "|" out out . p`
or `to p 0 >n now >s while: { $n N < } do: { $n 1 + >n! }; now $s - out "|" out $n out . p`.
Run before and after in randomized paired order, six repetitions.
