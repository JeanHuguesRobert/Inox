# Cactus stacks: scoped capacity experiment (2026-12-26)

GPT-6.2 under Jean Hugues Noel Robert's direction, Inox #42.
See [design and scope](../../research/inox-logical-control.md#first-native-scoped-capacity-experiment-2026-12-26).

The active C++ opt-in is in the canonical source. Build two binaries from
the same checkout, with matched flags:

```sh
npm run build
node builds/inox.js --build-targets
mkdir -p /tmp/inox-cactus-bench
g++ -std=c++17 -O3 -DINOX_FAST builds/inox.cpp -o /tmp/inox-cactus-bench/default-fast
g++ -std=c++17 -O3 -DINOX_FAST -DINOX_EXPERIMENTAL_CACTUS_STACKS=1 builds/inox.cpp -o /tmp/inox-cactus-bench/fast
python3 experiments/cactus-stacks-20261226/bench.py /tmp/inox-cactus-bench
npm run test:native-experimental-features
```

The benchmark uses taskset CPU 1 on Fracta2; adapt the affinity for other
hosts. It checks final arithmetic results, alternates cases in a seeded
order and reports medians of six observations. The loop timings include
the loop, block and VM operations, not just allocator or lookup latency.
In particular, the repeated allocation benchmark can reuse freed
areas; 51 ns is the difference of medians for this workload, not a
general allocation-latency guarantee. Initial per-lookup mode testing
was rejected after measuring ordinary local-loop slowdown; only the
boundary-selected version is integrated. Raw measurements are retained
in performance.json. No production deployment or activation.
