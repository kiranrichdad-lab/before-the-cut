import assert from 'node:assert/strict';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import '../site/geometry.js';
import '../site/mcp.js';

const ns = 'io.modelcontextprotocol/';
const version = '2026-07-28', legacy = '2025-11-25';
const clientInfo = { name: 'fixture', version: '1' };
const meta = { [ns + 'protocolVersion']: version, [ns + 'clientInfo']: clientInfo, [ns + 'clientCapabilities']: {} };
const initialize = { protocolVersion: legacy, capabilities: {}, clientInfo };
const frame = (id, method, params) => JSON.stringify({ jsonrpc: '2.0', id, method, params });
const modern = (id, method, params) => frame(id, method, { ...params, _meta: meta });
const invoke = (id, args) => modern(id, 'tools/call', { name: 'check_layout', arguments: args });
const parse = wire => JSON.parse(wire);
const stock = id => parse(readFileSync(new URL('../site/peers/' + id + '/' + id + '.network.json',
  import.meta.url), 'utf8')).metadata.stock;
function sample() {
  const s = stock('mill');
  const q = { w: 150, h: 200, qty: 12, material: 'Birch ply', thickness: 6 };
  return { stock: s, request: q, plan: CutMath.plans(s, q)[1] };
}
function roundtrip(lines) {
  const script = fileURLToPath(new URL('../tools/mcp-stdio.mjs', import.meta.url));
  const output = spawnSync(process.execPath, [script], {
    input: lines.join('\n') + '\n', encoding: 'utf8', timeout: 5000, maxBuffer: 256 * 1024
  });
  assert.equal(output.stderr, '');
  assert.equal(output.status, 0);
  assert(output.stdout.endsWith('\n'));
  return output.stdout.trimEnd().split('\n').map(parse);
}

test('browser transport verifies both orientations across orders, including an empty strip', t => {
  const fetch = t.mock.method(globalThis, 'fetch', () => { throw Error('Unexpected I/O'); });
  let count = 0;
  for (const s of [stock('mill'), stock('studio'), { ...stock('mill'), w: 797, h: 480 }]) {
    for (const [w, h, qty] of [[50, 50, 60], [150, 200, 12], [1200, 1200, 1]]) {
      const q = { ...sample().request, w, h, qty };
      for (const p of CutMath.plans(s, q)) {
        const before = structuredClone(p);
        assert.deepEqual(CutMCP.checkLayout(s, q, p), { ok: true, errors: [] });
        assert.deepEqual(p, before);
        count++;
      }
    }
  }
  assert(count >= 12);
  assert.equal(fetch.mock.callCount(), 0);
});

test('stored version, order, geometry and cut tampering each prevent a positive replay', () => {
  for (const mutate of [
    a => a.stock.version++, a => a.request.qty--, a => a.plan.jobs[0].x++,
    a => a.plan.sequence[0].x++, a => a.plan.panels[0].w++, a => a.plan.binding = 'unbound',
    a => a.plan.endCuts.pop(), a => a.plan.cuts--
  ]) {
    const args = sample();
    mutate(args);
    const result = CutMCP.checkLayout(args.stock, args.request, args.plan);
    assert.equal(result.ok, false);
    assert(result.errors.length);
  }
});

test('stateless discovery and the advertised read-only tool work on the shared server', () => {
  const send = CutMCP.createServer();
  const discovery = parse(send(modern(0, 'server/discover'))).result;
  assert.equal(discovery.resultType, 'complete');
  assert(discovery.supportedVersions.includes(version));
  assert.equal(discovery.capabilities.tools.listChanged, false);
  const listed = parse(send(modern('id', 'tools/list')));
  assert.equal(listed.id, 'id');
  assert.deepEqual(listed.result.tools.map(t => t.name), ['check_layout']);
  const [tool] = listed.result.tools;
  assert.equal(tool.annotations.readOnlyHint, true);
  assert.equal(tool.annotations.openWorldHint, false);
  assert.deepEqual(tool.inputSchema.required, ['stock', 'request', 'plan']);
  assert.deepEqual(tool.outputSchema.required, ['ok', 'errors']);
  const result = parse(send(invoke('test', sample()))).result;
  assert.equal(result.isError, false);
  assert.deepEqual(result.structuredContent, { ok: true, errors: [] });
  assert.deepEqual(parse(result.content[0].text), result.structuredContent);
});

test('negative evidence is a completed check and malformed input is a tool error', () => {
  const send = CutMCP.createServer();
  const input = sample();
  input.plan.version++;
  const result = parse(send(invoke('replayed', input))).result;
  assert.equal(result.structuredContent.ok, false);
  assert.equal(result.isError, false);
  for (const mutate of [
    a => a.plan.panels = Array(61).fill(a.plan.panels[0]),
    a => a.plan.sequence = Array(124).fill(a.plan.sequence[0]),
    a => a.plan.sequence[0].axis = 'z', a => a.plan.panels[0].w = 2.5,
    a => a.stock.kerf = 0, a => a.request.qty = 61, a => a.secret = 'private-example',
    a => a.stock.path = '/private-example', a => delete a.plan.sequence
  ]) {
    const args = sample();
    mutate(args);
    const wire = send(invoke(41, args));
    assert(!wire.includes('private-example'));
    const result = parse(wire).result;
    assert.equal(result.isError, true);
    assert.equal(result.structuredContent.ok, false);
  }
});

test('legacy initialization, notifications and tool call work over a real stdio pipe', () => {
  const result = roundtrip([
    frame(0, 'tools/list'), frame(1, 'initialize', initialize),
    frame(undefined, 'notifications/initialized'), frame(2, 'ping'), frame(3, 'tools/list'),
    frame(4, 'tools/call', { name: 'check_layout', arguments: sample() }),
    frame(undefined, 'notifications/cancelled', { requestId: 4 })
  ]);
  assert.deepEqual(result.map(m => m.id), [0, 1, 2, 3, 4]);
  assert.equal(result[0].error.code, -32602);
  assert.equal(result[1].result.protocolVersion, legacy);
  assert.deepEqual(result[2].result, {});
  assert.equal(result[3].result.tools[0].name, 'check_layout');
  assert.deepEqual(result[4].result.structuredContent, { ok: true, errors: [] });
});

test('bad version, metadata, malformed JSON and an oversize frame do not poison later stdio calls', () => {
  const result = roundtrip([
    '[]', '{', 'x'.repeat(CutMCP.maxBytes * 3),
    frame(1, 'server/discover', { _meta: {} }),
    frame(2, 'tools/list', { _meta: { ...meta, [ns + 'protocolVersion']: 'unsupported' } }),
    modern(3, 'tools/call', { name: 'write_file' }), modern(4, 'resources/list'),
    modern(5, 'server/discover'), invoke(6, sample())
  ]);
  assert.deepEqual(result.slice(0, 7).map(m => m.error.code), [-32600, -32700, -32600, -32602, -32022, -32602, -32601]);
  assert.equal(result[7].result.resultType, 'complete');
  assert.equal(result[8].result.structuredContent.ok, true);
});

test('local transport enforces UTF-8 bytes and rejects non-JSON inputs', () => {
  const send = CutMCP.createServer();
  assert.equal(parse(send('€'.repeat(22000))).error.code, -32600);
  const args = sample();
  args.plan.circular = args;
  assert.equal(CutMCP.checkLayout(args.stock, args.request, args.plan).ok, false);
});

