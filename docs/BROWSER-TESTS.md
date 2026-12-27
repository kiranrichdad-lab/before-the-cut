# Browser verification

Run this test against a freshly packaged local build before release. It uses a temporary browser profile with no account, API key or model provider. The test reads the real application and its downloaded JSON. It imports no application code.

## Prerequisites

- Use Node.js 22 or later and an installed copy of Chrome or Chromium. Set `CHROME` to an absolute executable path if detection fails.
- Make the test-only `playwright` package available to Node (version 1.48 or later for WebSocket interception). This package belongs outside the published site. An existing installation can be used through `NODE_PATH`.
- Follow the README build command with the exact base URL `http://127.0.0.1:8787`. Check that `dist/index.html`, the school network and both workshop folders are present. Leave port 8787 free.

If an approved development environment needs Playwright, the following optional provision step uses the npm registry. Run it outside the application directory. It downloads the automation library only. Skip it when Playwright is already available.

```sh
QA_DIR="$(mktemp -d)"
npm install --prefix "$QA_DIR" --no-save --package-lock=false --ignore-scripts --no-audit --no-fund playwright@1.56.1
export NODE_PATH="$QA_DIR/node_modules"
```

## Run

From the project root, execute the following command on a machine that permits a local listener and headless Chrome.

```sh
node tests/browser.mjs
```

The runner starts a read-only server on IPv4 loopback, then launches a clean browser context at each of 1440 × 900 and 390 × 844 CSS pixels. It rejects browser requests to other origins, unexpected HTTP methods and WebSockets. It blocks service workers. It reads each temporary download in memory and removes it. It shuts down its server and browser on exit. No separate server process, login or paid service is needed.

## Expected results

| User action | Required observation |
| --- | --- |
| Find panels | 12 panels from two workshops, with 6 in unchanged layouts |
| Lock mill orientation | 9 panels, with mill jobs kept in their original orientation |
| Reset and widen the blade to 4 mm | 8 panels and 4 missing at the original dimensions |
| Explicitly accept a smaller size | 12 panels at 150 × 199 mm, still using the 4 mm blade |
| Request seven 140 × 180 mm panels | The export and the answer to “How many panels fit?” both reflect the revised brief |
| Ask about a hypothetical two-panel request | The response changes to 2 of 2. The exported brief still requests seven |
| Decline peer access | The connected view shows zero, with no workshop requests before consent |
| Approve peer access | Both workshop manifests and their declared network files load from the test server |
| Open settings | The key control is visible without entering a credential |
| Interrupt the Mill manifest request in a fresh narrow browser | The Studio contributes six, and the interface states “North Mill excluded” |

Each exported plan must use an offered layout, keep four commissioned pieces at their approved dimensions, fit inside the stated sheets, leave room for the blade between pieces, and reconcile accepted quantities. The runner also checks horizontal page overflow at key steps, browser exceptions and failed HTTP responses.

Record the tested revision, build base URL, terminal output and exit status. A successful run prints the browser, Node and Playwright versions, both viewport passes and a separate failure-recovery pass, then exits with code zero. A syntax check alone is insufficient evidence. The narrow viewport uses desktop Chromium and does not establish physical phone compatibility. Run separate checks for keyboard navigation, screen readers, visual quality, real hosting, cross-origin behavior, the official validator and any optional provider integration. The network guard covers requests visible to Playwright. It cannot measure all traffic from the host operating system.

## Workshop Exchange round trip

The browser suite also visits the workshop and the school in separate clean contexts at both widths. A downloaded mill revision disables rotation. The school shows 12 until approval, then returns a plan with nine panels in 15 cuts. The workshop must confirm its assignment of three, then reject the same file when the revision increases. The editor makes no outbound data requests. See [the exchange guide](WORKSHOP.md) for manual steps. Test fixtures and different origins do not establish independent adoption.
