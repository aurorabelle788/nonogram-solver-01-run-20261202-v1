# Nonogram Solver — make.fun bounty entry

![Make.fun bounty](https://make.fun/badge/nonogram-solver-01-run-20261202.svg)
![Rank](https://make.fun/badge/nonogram-solver-01-run-20261202/aurorabelle788/nonogram-solver-01-run-20261202-v1/rank.svg)
![Reward](https://make.fun/badge/nonogram-solver-01-run-20261202/aurorabelle788/nonogram-solver-01-run-20261202-v1/reward.svg)

Entry for the [Build the best nonogram solver, 2 December 2026](https://make.fun/bounty/nonogram-solver-01-run-20261202) bounty on make.fun.

## The solver

A single self-contained program, `main.ts` (Node 22, standard library only,
nothing installed). It answers all 10 instances of a set in one run:

1. **Exact line solving** — forward/backward dynamic programming over block
   placements: a cell is fixed only when every placement consistent with the
   line agrees on it. Propagated to a fixed point over all rows and columns,
   with dirty-line tracking and reused scratch buffers.
2. **Bounded probing** — each unknown cell is tried both ways; a value that
   contradicts line solving is ruled out. Probe passes stop early once they
   have fixed enough cells.
3. **Depth-first search** — branches on the whole placements of the line
   with the fewest placements, falling back to a single cell of the
   most-constrained line. Search is incremental: only the lines touched by
   the branch are re-solved.

Everything is deterministic — no clock reads, no randomness — so two runs
write byte-identical outputs. All budgets are counts of work (probe passes,
search nodes) scaled by puzzle area, never wall-clock cutoffs. A puzzle the
search does not finish is still answered in the required format (unknown
cells written empty), so the entry passes the every-instance-answered gate.

## Practice-set results

Verified with the kit's own grader
(`node cli/makefun.mjs grade-local --kit . --bot <repo> --driver process`):

- **Score 600,000** — 6 of 10 instances solved exactly (the two 15–25, the
  two 20–30 and the two 40–50 puzzles); the four 60–70 puzzles are answered
  in format but unsolved.
- **answered 10, passed 1** — every instance answered in the required format.
- **11.4 s per execution**, 19% of the 60 s wall budget — inside a third of it.
- **Size 17,712 bytes** over the counted files, far under the 1 MiB cap.
- **L1 regrade reproduced byte for byte** — the two executions write
  identical outputs.

The four 60–70 puzzles are random density-~0.5 grids whose clues leave
~4,000 of ~4,300 cells unfixed by line solving alone, and whose exact
search trees only start contradicting ~100 decisions deep; they get a small
bounded attempt (a few probe passes and a few hundred search nodes) and are
answered in format. On three freshly drawn sets from the kit's own
generator the solver scored 500,000 / 600,000 / 600,000, so the practice
result is representative: the small and medium puzzles solve reliably and
the large ones are the long tail.

## Run it

```sh
mkdir -p out && MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

## Structure

- `main.ts` — the whole solver: line DP, propagation, probing, search, driver.
- `.makefun/owner.json` — the claim file naming the payout wallet.

## License

MIT — see [LICENSE](LICENSE).
