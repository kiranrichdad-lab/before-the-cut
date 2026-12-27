# Quality record

Revised build, 27 December 2026. Node 24.24.0 on Apple Silicon. The attached [test log](node-tests.txt) is from the packaged source build. It covers the portable scripts and the hosted entrypoint with controlled, in-memory transports. These are not live provider, public hosting, screen reader or browser results.

See [live inference](INFERENCE.md) for the separate real Chrome run and what it can establish.

## Results on 27 December

- All 103 tests passed in both the local and the published address configurations. The same cases ran twice. The log below records the local run.
- [Chrome captures](https://kiranrichdad-lab.github.io/before-the-cut/docs/walkthrough.html) show the two published networks, shop comparison, 4 mm blade trade and narrow layout. The page had no horizontal overflow at 320, 375, 390, 590, 600, 768, 790, 791, 820, 1024, 1280 or 1470 CSS pixels. These are desktop browser measurements.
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

