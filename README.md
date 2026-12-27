# Before the Cut

[Open the planner](https://kiranrichdad-lab.github.io/before-the-cut/) · [School network](https://kiranrichdad-lab.github.io/before-the-cut/school.network.json) · [Browser screenshots](https://kiranrichdad-lab.github.io/before-the-cut/docs/walkthrough.html) · [Real model test](docs/INFERENCE.md) · [Architecture](docs/ARCHITECTURE.md) · [Test evidence](docs/QUALITY.md) · [Apache-2.0](LICENSE)

**Can two workshops supply a class with 12 art panels from the sheets they already plan to cut?**

The school needs 150 × 200 mm panels. Each workshop has two existing pieces to make. With the original arrangements the leftover strips yield six panels in total. If both shops allow their existing pieces to turn 90°, the same sheets yield twelve. The proposal adds six straight cuts. See both layouts, inspect the geometry, and decide whether that trade is useful.

All stock and jobs are synthetic. This is a planning and negotiation example. It places no orders and produces no machine instructions.

![North Mill, three panels in the original layout and six after permitted rotation](docs/Comparison.svg)

## Try it

Use the [hosted application](https://kiranrichdad-lab.github.io/before-the-cut/) in a modern browser. The default planning workflow requires no sign-in, model key or payment. To run offline, follow the build steps below and open **preview/Before-the-Cut.html**.

1. Choose **Original**, then **Proposed**. Four existing pieces keep their dimensions. Each workshop contributes six school panels in the proposal.
2. Use **Replay cuts** to see the exact straight splits on either sheet. **Top view** uses equal horizontal and vertical scale within each diagram.
3. Lock the grain at North Mill. The shop disallows turning its two pieces. East Studio can still turn its pieces. Nine panels fit.
4. Reset, then switch on the **4 mm blade**. Only eight panels fit. Review the proposed change to 150 × 199 mm. Both shops now have a 199 mm strip. Making the panel one millimetre shorter restores twelve panels in 18 cuts. The original dimensions stay in force until you accept the new request. Acceptance rechecks the quantity, cuts and participating shops. A shop that declined this change stays excluded until reset or reconnection.
5. Reset and ask “Can East Studio supply 12 panels alone?” to test an alternative without editing the request. **Activity** shows workshop decisions and the verifier's checks.
6. Open **Workshops** and reduce one shop's maximum cuts to three. Applying the revision invalidates the earlier plan. **Save plan** rechecks the proposal and offers a printable summary or an auditable JSON handoff.

Open **Review offer** under a sheet. The two bars compare what this shop can supply before and after rearrangement. The assignment is what the coordinator actually requests from it. Choose a smaller class size to see why the two can differ. With a model configured, **Ask North Mill** explicitly limits the discussion to that one approved shop. Ordinary questions leave the choice of tools to the model.

## A workshop can decline the proposed change

Open [Workshop Exchange](https://kiranrichdad-lab.github.io/before-the-cut/Workshop-Exchange.html) or use the [two-person guide](docs/WORKSHOP.md). The operator sets the rules on their own device. For instance, a workshop can forbid rotation when a visible grain direction matters. Its offer drops from six panels to three. The school can preview the new total of nine, accept the revision and send a plan back. The workshop checks the assignment against its original rules. A later revision makes the returned plan stale.

No sign-in, shared API key or public hosting is needed for this file exchange. A separate publisher can also export three JSON files for a reviewed HTTPS integration. The two roles in the hosted example are still simulations under one publisher. No real school or supplier is represented.

The workshop selector uses embedded definitions in the portable file. In the hosted build, **Connect workshops** lists exact network destinations before reading them. Declined or unavailable workshops contribute nothing. Reset restores the embedded sample and clears model credentials.

## Build from source

Node.js 22 or later is required for the scripts. No npm installation is needed for the build or the main tests. Run from the repository root.

~~~sh
node tools/build.mjs
node --test tests/*.test.mjs
~~~

The builder produces the portable file and the static site in `dist/`. For local HTTP testing use the default build and a static server bound to 127.0.0.1 on port 8787. One option with Python installed is below.

~~~sh
python3 -m http.server 8787 --bind 127.0.0.1 --directory dist
~~~

Open <http://127.0.0.1:8787/>. The Python server serves one origin for local development. It does not configure the public CORS headers. See [browser checks](docs/BROWSER-TESTS.md) for separate desktop, mobile and outage tests.

## Publishable site layout

`site/` holds templates. **Serve the built files only.** The build substitutes public, absolute network addresses. A multi-origin build can be prepared without contacting any hosts.

~~~sh
SITE_URL=https://school.example/project \
MILL_URL=https://mill.example/project \
STUDIO_URL=https://studio.example/project \
node tools/build.mjs
~~~

Replace these example project bases with approved real addresses before release. The workshop bases precede `/peers/mill/` and `/peers/studio/`. Omit them for a single-host development build. Host the main files under the school project base, and the two peer directories at their respective locations. The school loads a public manifest, a resolved network document and a link map. Each workshop is an independently addressable network, with its own manifest, link map and definition. It can update its stock revision and local policy without modifying the school planner.

Configure public, anonymous HTTPS GET and CORS for every manifest, network and links document. `dist/_headers` is an example for compatible static hosts. Some hosts ignore it. Verify actual response headers and paths on the selected host, including from a separate browser origin. Require a clean browser run and the official [Cognizant conformance checker](https://github.com/cognizant-ai-labs/agentic-web) against the exact public URL before claiming compliance.

## What runs where

- **Default planner** uses declarative network definitions and deterministic, browser-local policy and geometry functions. The workshop agents evaluate rotation permissions, sheet dimensions, cut budgets and size flexibility. The school combines checked partial offers. Local questions support a limited set of intents. This mode uses no language model.
- **Optional model** uses a visitor-selected OpenAI-compatible router and a tool-capable model through **Model settings**. A key is held in tab memory. The selected provider may charge the visitor. Use only a key and model you are authorized to use. A successful save validates the settings format only. Provider access and browser CORS depend on the service.
- **Delegation** uses the current network's declared instructions and tools. A model can read the current request, ask the verifier about a hypothetical size, or consult an approved workshop about the exact dimensions. Only the three numerical arguments reach a workshop agent. No free-form user transcript, router credential or new instructions are sent to a workshop host. Approved peer definitions run inside the caller, using the caller's router. Model text is advisory. Counts, drawings and exports come from checked layouts.
- **Boundaries** include eight model requests, twelve tool calls and ninety seconds per question. Model-choice data streams into a bounded parser. Actions accept only validated fields, with no model-owned writes. Peer requests omit credentials, reject redirects and limit file size. There is no server, account store, analytics, machine control, remote MCP service or hidden model fallback.
- **Interoperability** is deliberately constrained to the supplied school and two workshop roles. Each uses a registered local action. The application is not a general-purpose Neuro SAN runtime. The same geometric witness can be checked through a [local MCP tool](docs/MCP.md) or the [offline audit CLI](docs/VERIFIER.md). Neither establishes a real supplier's identity.

See [architecture and trust boundaries](docs/ARCHITECTURE.md) for the data flow.

## Reproduce a real model turn without a provider key

The [manual browser workflow](.github/workflows/live.yml) verifies the model download and runs an actual tool-calling Qwen3-1.7B instance on the test machine. Chrome uses the same browser runtime as the public demo. It loads North Mill from its public URL after consent. The model server is temporary and only listens on loopback. The public Pages URL has no shared model service. The local rules work there immediately.

See [model test and limitations](docs/INFERENCE.md) for the evidence, the optional local setup, the two types of question and how a misleading model response led to a change.

## Geometric limits

The search compares two placements of two equal rectangular jobs per sheet, using integer millimetres and complete straight guillotine cuts. It tries both panel orientations and uniform grids in each spare strip. Grain constraints apply to the existing jobs. It maximizes fulfilled quantity across the offers. Ties favor fewer changed sheets, then fewer cuts, then fewer pickups.

The verifier replays every offered cut and checks each piece, blade width and bound stock revision. The search is limited to these layouts. It cannot prove global optimality, real stock availability, cost savings, structural suitability or environmental impact. The 15-minute export window for loaded public snapshots is a local freshness rule. The interface never locks inventory. Confirm all real work with a qualified workshop.

## This deployment

GitHub Pages serves the main branch at the project root. The original templates, data and application source live in `site/`. The root contains a static build. North Mill uses the repository’s raw GitHub host. East Studio uses the Pages host. Both read the versioned files in `site/peers/`. This exercises two HTTP origins under the same publisher. Neither shop represents a real supplier.

To reproduce the root build from the same definitions, run `node tools/pages.mjs` after the standard tests. It writes the served assets to the repository root. Review the diff before committing.

## Licence and attribution

Copyright 2026 kiranrichdad-lab. Original code, drawings and examples are released under the [Apache License, Version 2.0](LICENSE). This project used ChatGPT and parallel AI coding agents for research, design, implementation, tests and review. All example jobs are synthetic. The browser app has no third-party runtime dependencies. The optional browser tests use Playwright separately. This is an independent project with no claim of sponsor endorsement or certification.

