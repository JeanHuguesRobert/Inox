# Explicit branches — measured execution cost, 2026-12-26

Compare flat branch-if/else/end and ordinary literal blocks plus if-else
in the same native Fast Cactus-enabled engine at 2d80c88, ARM64 Fracta2,
GCC 13.3 -O2. Two million iterations per sample, six samples per form
and condition, randomized paired ordering on CPU 1. Inox now measures
the full loop after compilation, before printing the checked sum.
The comparison includes condition calculation, arithmetic and loop
overhead, not just branch instructions. See performance.json for raw
samples and bench.py for reproduction. Relative reduction of median
loop time: 7.96% always true, 8.03% always false, 5.83% alternating.
No claim of a general VM speedup. Some samples show host variability.
The benchmark predates the subsequent compiler-only flag refactoring.
