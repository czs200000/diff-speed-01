# A faster drop-in for makefun-diff

[![make.fun · diff-speed-01-run-20261126](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/czs200000/diff-speed-01/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/czs200000/diff-speed-01/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)

A faster drop-in for makefun-diff 1.0.0, for the [Diff two texts faster](https://make.fun/bounty/diff-speed-01-run-20261126) bounty ($100 in USDC).

`solve.js` answers every case exactly as makefun-diff 1.0.0 does — same
line splitting, same prefix/suffix trim, same Myers greedy search with
the deletion-first tie-break, same patch format — but faster: it interns
every distinct line to a small integer once, then runs that search over a
flat `Int32Array` trace of "old lines consumed" per (edit distance,
diagonal) instead of a linked list of heap objects per step, and rebuilds
the edit script by walking the trace backwards with the same choice rule.
`main.ts` is the driver: it reads every case from `/input/cases.json`,
answers each with `run`, and writes `/output/answers.json`.

## Run it

```sh
node main.ts
```

Node 22 or later, no dependencies, no network.
