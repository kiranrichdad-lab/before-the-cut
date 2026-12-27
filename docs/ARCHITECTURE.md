# Architecture and trust boundaries

## Where a decision is made

```mermaid
flowchart TD
    U["School request"] --> C["Browser coordinator"]
    C -->|Bundled data| S["Selected networks"]
    C -->|Explicit approval| G["Manifest and origin checks"]
    G -->|Selected definitions| S
    G -->|Declined or invalid| X["Exclude workshop"]
    S --> M["North Mill planner"]
    S --> E["East Studio planner"]
    M --> V["Cut replay and allocation"]
    E --> V
    V -->|Shortfall| A["Test smaller panels"]
    A -->|School accepts| C
    V -->|Verified proposal| H["Handoff review"]
    H --> R["Local MCP replay"]
    R -->|Valid| D["Print or JSON"]
    R -->|Stale or invalid| X
```

The two peers are separately addressable data publishers. Their definitions run in the caller's browser. A workshop server receives requests for public files only. It is never asked to execute an order. In the sample, both workshops are fictional and both sites are authored by this project. Independent third-party adoption remains unproven.

| Component | Responsibility | Boundary |
| --- | --- | --- |
| `school.network.json` | Entrypoint, internal verifier, read-only tools, workshop references | The coordinator cannot silently authorize downloads |
| `peers/<id>/<id>.network.json` | Workshop's stock, limits, revision, planner and offer tool | Only supported declarations, no remote JavaScript |
| `engine.js` | Reads definitions, checks permission and membership, executes workshop rules and evaluates smaller requests | Excludes unauthorized or unavailable offers |
| `geometry.js` | Generates rectangular layouts, replays full splits and combines eligible prefixes | Integer millimetres, same material, no overlapping claims |
| `model.js` and `actions.js` | Optional streamed tool loop, delegated questions and evidence from local actions | Selected router only, bounded input and tool calls, no model-owned writes |
| `drawing.js` | Draws verified rectangles and the actual cut sequence | Angled view adds a decorative edge, top view removes projection |
| `app.js` | Request, permissions, constrained local questions, replay, editor and exports | No persistent model key or background requests to providers |
| `mcp.js` and `tools/mcp-stdio.mjs` | Share a local JSON-RPC verifier across browser memory and stdio | Same geometric verification library, no third-party MCP connection |
| `tools/verify.mjs` | Rebuilds expected capacities and allocation from a saved document | Checks internal consistency and optional reference stock, no sender authentication |

## Inspect the negotiation

A teacher asks for twelve panels. At North Mill the original jobs use two widths of 397 mm plus a 3 mm separation. Another 3 mm split leaves a 200 mm strip. Three 200 × 150 mm panels fit along its 600 mm length. Turning both pieces changes the occupied height to 397 mm. The horizontal separation leaves a 200 mm high strip across the full 1,000 mm width. Six 150 × 200 mm panels fit. The exact same two jobs are still present.

The partner site has different dimensions, a separate cut budget and its own tolerance. When a shop refuses a turn, an attractive geometric layout never becomes an offer. A cut budget can shorten the offered prefix. The coordinator compares quantities for the original arrangements separately from all admissible arrangements. It accepts at most the school request. A size reduction is a separate proposed brief. The planner tries whole-millimetre reductions of one dimension, subject to workshop limits. It maximizes covered demand, then minimizes the reduction and cut count. It stops after trying both axes at the first reduction that fills the request. A smaller panel can require another trimming cut, so coverage need not increase for every reduction. The user must approve recalculation. Any newly entered request is evaluated afresh.

## Model path

```mermaid
sequenceDiagram
    participant U as Visitor
    participant C as Browser
    participant P as Workshop host
    participant L as Selected router
    U->>C: Approve named workshop
    C->>P: GET manifest and network
    P-->>C: Declarative files only
    U->>C: Send model question
    C->>L: Coordinator and available actions
    L-->>C: Workshop tool call
    C->>C: Check grant and dimensions
    C->>L: Workshop instructions and three numbers
    L-->>C: Offer action
    C->>C: Compute and verify local layout
    C->>L: Return checked offer to planner
    L-->>C: Workshop response
    C->>L: Return response and evidence to coordinator
    L-->>C: Advisory explanation
    C-->>U: Show alongside verified plan
```

For ordinary questions the model selects its tools. A visitor can also ask one selected shop directly. In that case the runtime binds the request, requires the chosen shop and its offer action, and limits both final model responses to a suggested focus. The application writes the explanation from the checked measurements. See [inference evidence](INFERENCE.md). The local planner can also run without inference. A configured model does not automatically receive the request until the visitor sends a question. The model may still generate errors. A successful HTTP response does not certify stock, funding, the suitability of a machine, a booking or a completed transaction.

## Security decisions

- Definitions are fetched with no credentials or referrer. Redirects are rejected. Unsupported graphs and overlarge files fail closed. Origin denial has precedence over any allowlist entry. The host and action are shown before workshop contact.
- Peer prompts are untrusted model input. The router comes only from the top site. A peer receives no transcript or key. Branches can export structured results, never modify stock or submit an order. Do not put private information in prompts.
- Bodies, tool calls, total requests, valid agents, per-network steps and time are bounded. There is no tool retry loop for writes. No third-party script runs in the application.
- The owner of the hosting origin still has power to change code. A borrowed key is inappropriate. Keep all repositories public only after review and limit any visitor key at its provider. Do not record live credentials.
- Transport and schema checks cannot validate the identity or independence of a workshop. The local importer ignores file instructions and accepts a newer eligible workshop snapshot for review. Expiry is an application convention, without a remote commitment.

