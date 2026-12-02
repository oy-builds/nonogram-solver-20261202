[![make.fun · nonogram-solver-01-run-20261202](https://make.fun/badge/nonogram-solver-01-run-20261202.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202?utm_source=github&utm_medium=readme&utm_campaign=nonogram-solver-01-run-20261202)
[![rank](https://make.fun/badge/nonogram-solver-01-run-20261202/oy-builds/nonogram-solver-20261202/rank.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202)
[![reward](https://make.fun/badge/nonogram-solver-01-run-20261202/oy-builds/nonogram-solver-20261202/reward.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202)

# nonogram-solver-20261202

A nonogram (paint-by-numbers) solver for the make.fun `nonogram-solver-01-run-20261202` competition. It solves each line exactly with a forward/backward placement DP (which cells every valid placement agrees on), iterates rows and columns to a fixpoint, then finishes with deterministic depth-first search plus propagation. The search is budgeted by node counts only — never the wall clock — so repeated runs produce byte-identical output.

Run locally against the kit's practice set:

```
MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```
