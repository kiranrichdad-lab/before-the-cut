# Replay one layout with MCP

Use `check_layout` to test whether a proposed rectangular layout survives a replay of its cuts. A school, workshop or local agent can use this same interface without running the web app. The tool needs no account, model, API key, package install, local port or network connection.

## What a successful check means

The verifier matches the sheet revision, request, material, orientation and blade width. It starts with one sheet and applies each cut to one remaining rectangle. Each of the two original jobs and every claimed panel must correspond to a distinct, separated piece.

The caller supplies all three inputs. A positive result establishes geometric consistency within this model. It cannot establish real inventory, authenticity, optimality, machine safety or workshop agreement. It covers a single offered layout. Run the [handoff audit](VERIFIER.md) for cross-workshop totals, cut budgets, size proposals and optional comparison with saved workshop definitions.

## Browser boundary

Load `site/geometry.js` before `site/mcp.js`. The synchronous client calls `CutMCP.checkLayout(stock, request, plan)` and returns `{ok, errors}`. It discovers the checker and lists tools once per page, then sends a fresh JSON-RPC call for each layout. Messages stay in memory. No server is launched by the browser.

Both the planner and MCP adapter use `CutMath.verify`. This adds an interoperable replay and a strict input boundary. It does not provide a second geometric algorithm. There is no HTTP endpoint or public MCP facade.

## Try a real stdio call

From the repository root with Node.js 22 or later, run the following command. It builds a sample layout from the included Mill definition, sends it through standard input and exits on EOF.

```sh
node --input-type=module <<'JS' | node tools/mcp-stdio.mjs
import { readFileSync } from 'node:fs';
import './site/geometry.js';
const {stock} = JSON.parse(readFileSync('site/peers/mill/mill.network.json', 'utf8')).metadata;
const request = {w:150, h:200, qty:12, material:'Birch ply', thickness:6};
const plan = CutMath.plans(stock, request)[1];
const _meta = {
  'io.modelcontextprotocol/protocolVersion': '2026-07-28',
  'io.modelcontextprotocol/clientInfo': {name:'replay-demo', version:'1'},
  'io.modelcontextprotocol/clientCapabilities': {}
};
const params = {name:'check_layout', arguments:{stock,request,plan}, _meta};
console.log(JSON.stringify({jsonrpc:'2.0', id:1, method:'tools/call', params}));
JS
```

Expect `result.structuredContent.ok` to be true and `errors` to be empty. To try a failure, add `plan.sequence[0].x++` after constructing the layout. For an exported handoff, supply `doc.offers[i].stock`, `doc.request` and one complete `doc.offers[i].plans[j]`. Keep the complete offered layout even when the school accepts fewer panels.

## Protocol contract

A local MCP client can launch `node` with the absolute path to `tools/mcp-stdio.mjs` as its single argument. Each line contains one UTF-8 JSON-RPC 2.0 message, up to 65,536 bytes excluding the newline. The process writes only protocol replies to standard output. Notifications produce no reply. Closing the input ends the process. Oversized lines are discarded through the next newline. No files named by requests are read or written.

| Interface | Supported behavior |
| --- | --- |
| [2026-07-28 discovery](https://modelcontextprotocol.io/specification/2026-07-28/server/discover) | Stateless requests include protocol version and client capabilities in each request’s `params._meta`. `server/discover` reports the available versions. |
| [2025-11-25 lifecycle](https://modelcontextprotocol.io/specification/2025-11-25/basic/lifecycle) | Send `initialize` with protocol version, client identity and capabilities, then `notifications/initialized`. |
| [Tool methods](https://modelcontextprotocol.io/specification/2026-07-28/server/tools) | `tools/list` describes one read-only tool and its strict schemas. `tools/call` accepts exactly `stock`, `request` and `plan`. `ping` is also supported. |
| Results | Inspect `structuredContent.ok`. A completed negative check has `ok: false` with an explanatory error. Invalid arguments set `isError: true`. JSON-RPC errors indicate protocol failures. |
| Bounds | Up to 60 panels, 2 existing jobs, 2 spare strips and 123 cuts per sheet. All measurements use integer millimetres. No batch RPC, pagination, writes or client callbacks. |

The [stdio transport](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/stdio) runs one short synchronous replay at a time. An already completed operation cannot be cancelled retroactively. A third-party client may send inputs to its own services. Use synthetic data and review that client's data controls before connecting it.

Run `node --test tests/mcp.test.mjs` to exercise both the in-memory client and the subprocess transport, including malformed frames, stale versions and altered geometry. These are local integration tests. They do not establish interoperability with every MCP client.
