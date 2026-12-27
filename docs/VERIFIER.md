# Check a saved plan offline

Choose **Save plan** and **Download JSON** in the browser. Run these commands from the repository root with Node.js 22 or later. Replace `handoff.json` with the path of the saved file. No package installation, credentials or internet connection is required.

```sh
node tools/verify.mjs handoff.json
node tools/verify.mjs handoff.json --peers site/peers
```

The first command checks whether the recorded inputs support the claimed result. The second also compares each included workshop with a local reference. Supply a directory you trust containing `mill/mill.network.json` and `studio/studio.network.json`. Each file provides `metadata.stock` and `metadata.policy`. Even a valid local experiment that changes the cut width, rotation permission or revision will differ from the original reference. Excluded workshops have no offers to compare.

For the default request the expected summary is `12/12 panels, 6 before replanning, 0 missing`. A shortfall is a legitimate result. Check the actual panel count before using the proposal.

| Exit code | Meaning |
| --- | --- |
| 0 | The snapshot passed all requested checks, or help was displayed. |
| 1 | Input failed a check, was unreadable, or exceeded 1 MiB per file. |
| 2 | The command arguments were incorrect. |

## What gets checked

- The `before-the-cut/1` brief and both workshop identities must be accounted for. A shop can make an offer or be excluded.
- For each offer, the verifier reconstructs the allowed layouts and limits them to the workshop’s cut budget. The geometry checker replays each cut on a remaining rectangle, checks blade width and verifies the two reserved jobs and every proposed panel.
- The verifier recomputes allocations and compares the full result, including baseline, changes, shortfall and cut counts. A workshop may offer more panels than are needed. Only its first `count` panels and first `usedCuts` cuts are selected.
- Any recorded smaller proposal must improve fulfilment with eligible shops and match the proposed quantity and participants. It is separate from the requested size. The verifier does not require an alternative or prove the best possible size was proposed.

## Trust boundary

The CLI reads local JSON and uses the same `site/geometry.js` planner and allocator as the browser. It runs separately from the browser coordinator and model. Shared algorithm errors remain possible. The solver compares a bounded set of rectangular layouts. It cannot establish a global optimum.

An internally consistent rewrite can pass the first command. Even with trusted reference files, the tool cannot authenticate the sender, confirm the original request, prove an exclusion, check narrative text or event history, or verify real inventory, safety or consent. Treat the handoff as a simulated planning proposal. It grants no authority to cut or reserve stock.

Run the regression checks with `node --test tests/verify.test.mjs tests/geometry.test.mjs`.
