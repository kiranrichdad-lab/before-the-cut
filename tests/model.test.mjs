// The HTTP boundary is replaced with local protocol fixtures. These tests
// exercise the real graph loader, tool loop and planner without a provider.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import '../site/geometry.js';
import '../site/engine.js';
import '../site/model.js';

const origin = 'https://workshop.example';
const base = origin + '/classroom';
function site(name) {
  const root = new URL('../site/' + (name === 'school' ? '' : 'peers/' + name + '/'), import.meta.url);
  const read = file => JSON.parse(readFileSync(new URL(file, root), 'utf8')
    .replaceAll('__BASE__', base).replaceAll('__ORIGIN__', origin));
  const manifest = read('agent-manifest.json');
  return { manifest, links: read('links.json'), network: read(manifest.networks[0].hocon) };
}
const school = site('school'), mill = site('mill'), studio = site('studio');
const size = { w: 150, h: 200, qty: 12 };
const spec = { material: 'Birch ply', thickness: 6 };
const config = { key: 'unit-test-only-dummy-value', url: CutModel.routers[0], model: 'gpt-4.1-mini' };
const action = execute => ({ description: 'Read this test site.', effect: 'read', execute });

function scenario(overrides = {}) {
  const events = [], executed = [];
  const track = (name, fn) => action(args => { executed.push(name); return fn(args); });
  const plan = dims => {
    const doc = CutEngine.plan(school, { mill, studio }, { ...spec, ...dims });
    const { total, baseline, missing } = CutEngine.recheck(doc, { mill, studio });
    return { total, baseline, missing };
  };
  const params = {
    network: school.network, front: 'coordinator', request: 'Class 8A needs twelve panels.',
    config, onEvent: e => events.push(e),
    actions: {
      website_read_request: track('request', () => size),
      website_read_plan: track('plan', () => plan(size)),
      website_find_panels: track('find', () => plan(size)),
      website_try_size: track('try', plan)
    }, ...overrides
  };
  return { events, executed, params, run: () => CutModel.run(params) };
}
const call = (name, args = {}, id = 'call-1') =>
  ({ id, type: 'function', function: { name, arguments: JSON.stringify(args) } });
const json = (...calls) => Response.json({ choices: [{
  message: { content: null, tool_calls: calls }, finish_reason: 'tool_calls'
}] });
const answer = text => Response.json({ choices: [{ message: { content: text }, finish_reason: 'stop' }] });
function sse(deltas, reason) {
  const records = deltas.map((delta, i) => ({
    choices: [{ delta, finish_reason: i === deltas.length - 1 ? reason : null }]
  }));
  const wire = ': keep alive\r\n\r\n' + records.map(x => 'data: ' + JSON.stringify(x) + '\r\n\r\n').join('') +
    'data: [DONE]\r\n\r\n';
  const bytes = new TextEncoder().encode(wire);
  let start = 0;
  return new Response(new ReadableStream({
    pull(c) {
      if (start >= bytes.length) return c.close();
      c.enqueue(bytes.slice(start, ++start)); // Split CRLF pairs and UTF-8.
    }
  }), { headers: { 'Content-Type': 'text/event-stream; charset=UTF-8' } });
}
function intercept(t, ...answers) {
  const sent = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    sent.push({ url, options, ...JSON.parse(options.body) });
    const response = answers.shift();
    if (!response) throw Error('Unexpected model request');
    return typeof response === 'function' ? response() : response;
  });
  return sent;
}

test('network references, published capabilities, manifests and runtime roles agree', () => {
  for (const current of [school, mill, studio]) {
    const { manifest, network, links } = current;
    const { name, front_man } = manifest.networks[0];
    assert.equal(CutModel.validate(network, front_man), true);
    assert.equal(CutEngine.validateSite(current, name), current);
    assert.equal(manifest.llm_router.byok_router, config.url);
    assert.equal(manifest.llm_router.mock, false);
    assert.equal(links.version, 1);
    const declared = manifest.actions.agentTools.map(name => 'website_' + name).sort();
    assert.deepEqual(network.tools.filter(t => t.toolbox).map(t => t.name).sort(), declared);
    assert.deepEqual(Object.keys(links.networks[name]), name === 'school' ? ['mill', 'studio'] : []);
    if (name !== 'school') assert.equal(CutEngine.resolve(school, name).href, base + '/peers/' + name + '/' + name);
  }
  assert.notDeepEqual(mill.network.metadata.policy, studio.network.metadata.policy);
});

test('malformed graph, extra grants, unknown capability and wrong front are rejected', () => {
  for (const mutate of [
    g => g.tools.push(g.tools[0]), g => g.tools[0].tools.push('website_delete'),
    g => g.tools[1].tools.push('website_find_panels'), g => g.tools[1].tools.push('coordinator'),
    g => g.tools[0].class = 'plugin', g => g.tools[0].allow = { sly_data: true },
    g => g.tools[0].tools.push({ url: 'https://example.org/mcp' }),
    g => g.tools[0].tools[4] = 'http://example.org/peers/mill/mill',
    g => g.tools[0].instructions = '', g => g.max_steps = 100
  ]) {
    const graph = structuredClone(school.network);
    mutate(graph);
    assert.throws(() => CutModel.validate(graph, 'coordinator'));
  }
  assert.throws(() => CutModel.validate(school.network, 'verifier'));
});

test('SSE handles interleaved call indices and individual bytes, then forwards verified counts', async t => {
  const sent = intercept(t, sse([
    { tool_calls: [{ index: 0, id: 'r', type: 'function', function: { name: 'website_read_', arguments: '{' } }] },
    { tool_calls: [{ ...call('website_find_panels', {}, 'f'), index: 1 }] },
    { tool_calls: [{ index: 0, function: { name: 'request', arguments: '}' } }] }, {}
  ], 'tool_calls'), sse([{ content: '12 × ' }, { content: 'panels' }, {}], 'stop'));
  const task = scenario();
  assert.equal(await task.run(), '12 × panels');
  assert.deepEqual(task.executed, ['request', 'find']);
  assert.equal(sent.length, 2);
  assert.equal(sent[0].messages[0].content, school.network.tools[0].instructions);
  assert.deepEqual(sent[1].messages.slice(-2).map(m => m.tool_call_id), ['r', 'f']);
  assert.deepEqual(JSON.parse(sent[1].messages.at(-2).content), size);
  assert.equal(JSON.parse(sent[1].messages.at(-1).content).total, 12);
  for (const req of sent) {
    assert.equal(req.url, config.url + '/chat/completions');
    assert.equal(req.options.headers.Authorization, 'Bearer ' + config.key);
    assert.equal(req.options.redirect, 'error');
    assert.equal(req.options.credentials, 'omit');
    assert.equal(req.options.referrerPolicy, 'no-referrer');
    assert(!req.options.body.includes(config.key));
    assert.equal(req.stream, true);
    assert.equal(req.max_completion_tokens, CutModel.limits.tokens);
  }
  assert(!JSON.stringify(task.events).includes(config.key));
  assert(task.events.some(e => e.status === 'ok' && e.tool === 'website_find_panels'));
});

test('specialist has its own prompt and rights and returns a fresh hypothetical result', async t => {
  const sent = intercept(t, json(call('verifier', { request: 'Try 1200 by 1200.' })),
    json(call('website_try_size', { w: 1200, h: 1200, qty: 12 })), answer('None fit.'), answer('Review complete.'));
  const task = scenario();
  assert.equal(await task.run(), 'Review complete.');
  assert.deepEqual(task.executed, ['try']);
  assert.equal(sent[1].messages[0].content, school.network.tools[1].instructions);
  assert.deepEqual(sent[1].tools.map(t => t.function.name), ['website_read_plan', 'website_try_size']);
  const review = JSON.parse(sent[3].messages.at(-1).content);
  assert.equal(review.evidence.missing, 12);
  assert.equal(review.review, 'None fit.');
});

test('consented peer gets three integers, the original router, and only its own offer action', async t => {
  const sent = intercept(t, json(call('mill', size)), json(call('website_offer', size)),
    answer('Workshop evaluated.'), answer('Checked.'));
  let seen;
  const task = scenario({ peers: { mill: async args => {
    seen = args;
    const graph = structuredClone(mill.network);
    graph.llm_config = { model_name: 'different', base_url: 'https://elsewhere.invalid' };
    return { network: graph, front: 'mill_planner', actions: {
      website_offer: action(dims => {
        const result = CutEngine.offer(mill, 'mill', { ...spec, ...dims });
        return { revision: result.stock.version, capacities: result.plans.map(p => p.capacity) };
      })
    } };
  } } });
  assert.equal(await task.run(), 'Checked.');
  assert.deepEqual(seen, size);
  assert(sent.every(req => req.url.startsWith(config.url) && req.model === config.model));
  assert.deepEqual(sent[1].tools.map(t => t.function.name), ['website_offer']);
  assert.deepEqual(JSON.parse(sent[1].messages[1].content), size);
  assert(!sent[1].options.body.includes('Class 8A'));
  assert.equal(JSON.parse(sent[3].messages.at(-1).content).offer.revision, 1);
});

test('no consent or added fields cannot cause a workshop load or a read', async t => {
  const sent = intercept(t, json(
    call('mill', { ...size, token: 'unexpected' }, 'm'),
    call('studio', size, 's'), call('website_read_plan', { id: 'unknown' }, 'p')
  ), answer('Permission needed.'));
  let called = 0;
  const task = scenario({ peers: { mill: () => { called++; }, studio: () => null } });
  await task.run();
  assert.equal(called, 0);
  assert.deepEqual(task.executed, []);
  assert.equal(sent.length, 2);
  assert(sent[1].messages.slice(-3).every(m => JSON.parse(m.content).ok === false));
});

test('a workshop cannot expand an approved request', async t => {
  const sent = intercept(t, json(call('studio', size)), json(call('website_offer', { ...size, qty: 24 })),
    answer('No evidence.'), answer('Unavailable.'));
  let count = 0;
  await scenario({ peers: { studio: async () => ({
    network: studio.network, front: 'studio_planner', actions: { website_offer: action(() => count++) }
  }) } }).run();
  assert.equal(count, 0);
  assert.equal(JSON.parse(sent[3].messages.at(-1).content).ok, false);
});

test('unknown or out-of-role tools fail before any action in a batch', async t => {
  intercept(t, json(call('website_read_plan'), call('website_try_size', size, 'other')));
  const task = scenario();
  await assert.rejects(task.run, /policy/);
  assert.deepEqual(task.executed, []);
});

test('a write or unclassified action cannot be offered on the read-only graph', async t => {
  const sent = intercept(t);
  for (const effect of ['write', 'irreversible', undefined]) {
    const task = scenario();
    task.params.actions.website_find_panels.effect = effect;
    await assert.rejects(task.run, /action/);
  }
  assert.equal(sent.length, 0);
});

test('disallowed endpoint, missing key, key in question and key in model ID fail before HTTP', async t => {
  const sent = intercept(t);
  for (const url of ['http://api.openai.com/v1', 'https://api.openai.com@host.invalid/v1',
    'https://api.openai.com/v1?x=1', 'https://localhost/v1', 'https://api.openai.com/v1#debug']) {
    await assert.rejects(scenario({ config: { ...config, url } }).run);
  }
  for (const bad of [{ key: '' }, { key: 'unsafe\nheader' }, { model: config.key }]) {
    await assert.rejects(scenario({ config: { ...config, ...bad } }).run);
  }
  await assert.rejects(scenario({ request: 'repeat ' + config.key }).run);
  assert.equal(sent.length, 0);
});

test('provider errors, tool data and response echoes cannot disclose the configured key', async t => {
  const sent = intercept(t, () => { throw Error(config.key); }, new Response(config.key, { status: 401 }),
    answer(config.key), json(call('website_read_plan')));
  for (let i = 0; i < 4; i++) {
    const task = scenario();
    task.params.actions.website_read_plan.execute = () => ({ text: config.key });
    await assert.rejects(task.run, e => !e.message.includes(config.key));
    assert(!JSON.stringify(task.events).includes(config.key));
  }
  assert.equal(sent.length, 4);
});

test('incomplete, excessive or malformed replies never dispatch', async t => {
  const sent = intercept(t, sse([{ tool_calls: [call('website_read_request')] }], null),
    answer('x'.repeat(131073)), new Response('{'),
    json({ ...call('website_find_panels'), function: { name: 'website_find_panels', arguments: '{' } }));
  for (let i = 0; i < 4; i++) {
    const task = scenario();
    await assert.rejects(task.run);
    assert.deepEqual(task.executed, []);
  }
  assert.equal(sent.length, 4);
});

test('step, tool and request ceilings are shared across nested agents', async t => {
  const read = () => json(call('website_read_request'));
  const multi = () => json(...Array.from({ length: 5 }, (_, i) => call('website_read_request', {}, 'a' + i)));
  const pairs = () => [json(call('verifier', { request: 'Check.' })), answer('Checked.')];
  const sent = intercept(t, ...Array.from({ length: school.network.max_steps }, read),
    multi(), multi(), multi(), ...Array.from({ length: 4 }, pairs).flat());
  const task = scenario();
  await assert.rejects(task.run, /limit/);
  assert.equal(sent.length, school.network.max_steps);
  const crowded = scenario();
  await assert.rejects(crowded.run, /limit/);
  assert.equal(crowded.executed.length, 10);
  const before = sent.length;
  const nested = scenario();
  assert.equal(await nested.run(), 'Checked.');
  assert.equal(sent.length - before, CutModel.limits.requests);
  assert.equal(sent.at(-1).tools, undefined);
  assert.equal(JSON.parse(sent.at(-1).messages.at(-1).content).ok, false);
  assert(nested.events.some(e => e.tool === 'verifier' && e.status === 'blocked'));
});

test('cancellation stops a turn even if a tool ignores the signal', async t => {
  const controller = new AbortController();
  const sent = intercept(t, json(call('website_read_plan')));
  const task = scenario({ signal: controller.signal });
  task.params.actions.website_read_plan.execute = () => {
    controller.abort();
    return new Promise(() => {});
  };
  await assert.rejects(task.run, /stopped/);
  await assert.rejects(task.run, /stopped/);
  assert.equal(sent.length, 1);
});
