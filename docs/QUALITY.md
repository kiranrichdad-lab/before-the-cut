# Quality record

Workshop Exchange release, 27 December 2026. The [local test log](node-tests.txt) covers the built scripts on Apple Silicon with Node 24.24.0. The public runner supplies separate HTTP, Chrome and model evidence.

See [live inference](INFERENCE.md) for the separate real Chrome run and what it can establish.

## Results on 27 December

- [Public test run on a03ede4](https://github.com/kiranrichdad-lab/before-the-cut/actions/runs/52085317094) passed 114 tests with zero skipped. The HTTP test used three ephemeral origins and 17 reads. The local workstation denied loopback listeners, so 113 passed with one socket test skipped in each of the default and Pages configurations.
- The same run transferred downloaded files between two isolated Chrome sessions at 1440 × 900 and 390 × 844. Blocking rotation at the mill left the school at twelve until approval. The revised total was nine in fifteen cuts. The mill checked its three panels, then rejected the same plan under a newer revision. See the [exchange protocol and limitations](WORKSHOP.md).
- That run also confirmed real Qwen inference with two verified tool calls for directed delegation and a separate request tool chosen by the model. Inference ran on the temporary runner. The public planner works without model access.
- Earlier [Chrome captures](https://kiranrichdad-lab.github.io/before-the-cut/docs/walkthrough.html) show the two published networks, shop comparison, 4 mm blade trade and narrow layout. The page had no horizontal overflow at 320, 375, 390, 590, 600, 768, 790, 791, 820, 1024, 1280 or 1470 CSS pixels. These are desktop browser measurements.
- [Real model evidence](INFERENCE.md) records two actual Qwen turns using synthetic data on a temporary test machine. The free Pages demonstration runs its planning rules without a model. A credentialed external API was not tested.
- A separate review found that accepting a smaller panel could silently bring back a workshop that declined the change. The regression failed with eight panels instead of four. In [the revised public build](https://github.com/kiranrichdad-lab/before-the-cut/commit/1b6abe6357f37d4de2b1aa60f667fe1dc9aee23b), set North Mill’s size flexibility to zero and ask for twelve 205 × 210 mm panels. Approve the suggested width of 200 mm. Chrome kept only East Studio, four panels, seven cuts and two replayed layouts in Save plan. The automated test checks the downloaded JSON and repeat calculation.
- The [sponsor checker workflow](https://github.com/kiranrichdad-lab/before-the-cut/actions/workflows/conformance.yml) uses scripted responses. A pass there does not establish hosted language model access or contest acceptance.

## Reproduce

~~~sh
node tools/build.mjs
node --test tests/*.test.mjs
node tools/comparison.mjs
~~~

For a separate-origin test build only, substitute non-resolving example addresses. The UI test intercepts all requests locally.

~~~sh
SITE_URL=https://school.example/app MILL_URL=https://mill.example/project STUDIO_URL=https://studio.example/project node tools/build.mjs
node --test tests/ui.test.mjs
node tools/build.mjs
~~~

## Evidence and gaps

| Test | What it establishes | What remains |
| --- | --- | --- |
| Seeded geometry and exhaustive small allocations | Rectangular dimensions, permitted rotations, blade clearance, full cut sequences, binding to inputs, and allocation priority | Other shapes, mixed packings and real machining constraints |
| Loaded graph and action tests | Front agents, tool restrictions, separate policies, material, denial precedence, exact origin matching, missing workshops and stale proposals | Public hosting and cross-origin headers |
| Workshop exchange | Two roles, operator-owned drafts, file preview and acceptance, verification against the current draft, stale-plan rejection | Trust in the sender, other operators and real workshop constraints |
| Mocked model and stream tests | Nested delegation, tool scope, cancellation, validation, credentials limited to model transport and response bounds | Live provider CORS, model quality, latency and provider usage |
| DOM fixture | Actual built scripts against a narrow event model, including downloads, denied contact, different workshop revisions and failure handling | Layout, focus, browser download prompts, clipboard, printer, keyboard and mobile behavior |
| CLI and MCP | Offline proposal comparison, stdio pipes, single-sheet replay, malformed inputs, size and schema limits | Interoperability with a separately installed MCP client |
| Generated figure | Manual inspection of a plan rendered from verified coordinates | A browser screenshot of the complete interface |

## Manual release checks

- Run [browser verification](BROWSER-TESTS.md) on a clean profile and inspect keyboard-only, high zoom, reduced motion and narrow layouts. Test native file import and print. Confirm the proposed plan cannot be exported after a dirty edit or a loaded snapshot expiry.
- Confirm school and workshop manifests, definitions and links are public, correct MIME types, readable from another origin, and served from a stable HTTPS host without authentication.
- Verify the browser has no background model request. Observe no workshop traffic on decline. Load one workshop only, then both. View the network evidence and compare one fresh policy revision. Check a real failing URL under controlled conditions.
- Test a tool-capable visitor model only through an authorized zero-cost path. Inspect actual model delegation, action arguments and the resulting visible evidence. Clear the key before recording. Never claim a working provider from a mocked response.
- Run the current official conformance checker against the final URL. Save its output with the build revision. Recheck the published terms, preserve the judged revision and keep the URL available during judging.
- Keep source rights, the Apache-2.0 licence and dependency notices intact when releasing any updates.

