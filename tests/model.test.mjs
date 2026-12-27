// The HTTP boundary is replaced with local protocol fixtures. These tests
// exercise the real graph loader, tool loop and planner without a provider.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import '../site/geometry.js';
import '../site/engine.js';
import '../site/model.js';
import '../site/actions.js';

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
const config = { key: 'unit-test-only-dummy-value', url: CutModel.routers[0], model: 'gpt-5.4-mini' };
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

// The explicit path uses real grants and checked layout evidence. Only the
// router's transport is replaced. A tool call must originate in its response.
function classroom(consult, sites = { mill, studio }) {
  const doc = CutEngine.plan(school, sites, { ...spec, ...size });
  return scenario({ ...CutActions.create({ school, sites, doc }), consult });
}

function streamedTool(id) {
  return sse([
    { role: 'assistant', content: '' },
    { tool_calls: [{ index: 0, type: 'function', id: 'call-' + id, function: { name: id, arguments: '' } }] },
    { tool_calls: [{ index: 0, id: 'call-' + id, function: { name: id, arguments: '{"w":1' } }] },
    { tool_calls: [{ index: 0, id: null, function: { name: null, arguments: '50,"h":200,' } }] },
    { tool_calls: [{ index: 0, function: { arguments: '"qty":12}' } }] }, {}
  ], 'tool_calls');
}
function explicitReplies(id) {
  return [streamedTool(id), streamedTool('website_offer'), sse([{ content: 'Workshop reply.' }, {}], 'stop'),
    sse([{ content: 'Coordinator reply.' }, {}], 'stop')];
}

for (const id of ['mill', 'studio']) {
  test('explicit ' + id + ' consultation forces exactly two named calls and two tool-free summaries', async t => {
    const sent = intercept(t, ...explicitReplies(id));
    const task = classroom(id);
    assert.match(await task.run(),/Model suggestion withheld.*6 of 12.*No stock reserved/);
    assert.equal(sent.length, 4);
    for (const [index, name] of [[0, id], [1, 'website_offer']]) {
      const req = sent[index];
      assert.deepEqual(req.tool_choice, { type: 'function', function: { name } });
      assert.equal(req.parallel_tool_calls, false);
      assert.deepEqual(req.tools.map(tool => tool.function.name), [name]);
      for (const key of Object.keys(size)) {
        assert.deepEqual(req.tools[0].function.parameters.properties[key].enum, [size[key]]);
      }
    }
    for (const req of sent.slice(2)) {
      assert.equal(req.tools, undefined);
      assert.equal(req.tool_choice, undefined);
    }
    assert.equal(sent[0].messages[0].content, school.network.tools[0].instructions);
    assert.equal(sent[1].messages[0].content, (id === 'mill' ? mill : studio).network.tools[0].instructions);
    assert.deepEqual(JSON.parse(sent[1].messages[1].content), size);
    for (const req of sent.slice(1, 3)) assert(!req.options.body.includes('Class 8A'));
    assert(sent.every(req => req.model === config.model && req.url === config.url + '/chat/completions'));
    const payload = JSON.parse(sent[3].messages.find(m=>m.role==='tool').content);
    assert.match(payload.explanation,/Model suggestion withheld.*6 of 12.*No stock reserved/);
    assert.equal(payload.offer.workshop.id, id);
    assert.deepEqual(task.events.filter(e => e.evidence).map(e => e.evidence), [
      { id, revision: 1, ...size, total: 6, baseline: 3, missing: 6 }
    ]);
  });
}

test('an unforced turn can correct a rejected size and still reach the workshop', async t => {
  const sent = intercept(t, json(call('mill', { ...size, w: 151 })), ...explicitReplies('mill'));
  const task = classroom(undefined);
  assert.equal(await task.run(), 'Coordinator reply.');
  assert.equal(sent.length, 5);
  assert(sent.every(req => req.tool_choice === undefined));
  assert.equal(JSON.parse(sent[1].messages.at(-1).content).ok, false);
  const statuses = task.events.filter(e => e.tool === 'mill').map(e => e.status);
  assert.deepEqual(statuses, ['start', 'blocked', 'start', 'ok']);
  assert.equal(JSON.parse(sent[4].messages.at(-1).content).offer.total, 6);
});

test('explicit permission must already exist for the requested workshop before any inference', async t => {
  const sent = intercept(t);
  for (const invalid of [null, '', false, ['mill'], 'other']) {
    await assert.rejects(classroom(invalid).run, /Select one/);
  }
  await assert.rejects(classroom('studio', { mill }).run, /approval/);
  const task = classroom('mill');
  task.params.actions.website_read_request.execute = () => ({ request: size, ok: true });
  await assert.rejects(task.run, /approval/);
  assert.equal(sent.length, 0);
});

test('an explicit consultation rejects absent, duplicate, extra, malformed or changed tool arguments', async t => {
  const invalid = [
    answer('No tool used'), json(call('studio', size)), json(call('mill', size), call('mill', size, 'b')),
    json(call('mill')), json(call('mill', { ...size, h: 201 })), json(call('mill', { ...size, notes: 'secret' })),
    json(call('mill', { ...size, qty: '12' })), json(call('mill', { ...size, qty: 0 })),
    ...['{', '{"w":60,"w":150,"h":200,"qty":12}'].map(raw =>
      json({ ...call('mill'), function: { name: 'mill', arguments: raw } }))
  ];
  const sent = intercept(t, ...invalid);
  for (let i = 0; i < invalid.length; i++) {
    const task = classroom('mill');
    let attempts = 0;
    task.params.peers.mill = () => { attempts++; };
    await assert.rejects(task.run, /exact approved/);
    assert.equal(attempts, 0);
    assert(!task.events.some(e => e.evidence));
  }
  assert.equal(sent.length, invalid.length);
});

test('no plain-text substitute or changed peer dimensions can stand in for a checked offer', async t => {
  const invalid = [answer('I think it fits'), json(call('website_offer', { ...size, qty: 10 })),
    json(call('website_offer', { ...size, tag: 'hidden' })), json(call('website_read_request'))];
  const sent = intercept(t, ...invalid.flatMap(bad => [json(call('studio', size)), bad]));
  for (let i = 0; i < invalid.length; i++) {
    const task = classroom('studio');
    await assert.rejects(task.run, /exact approved/);
    assert(!task.events.some(e => e.evidence || e.tool === 'website_offer'));
  }
  assert.equal(sent.length, invalid.length * 2);
});

test('denied, stale or inconsistent local evidence never reaches a model summary', async t => {
  const corruptions = [
    () => null, () => ({ ok: false }), () => ({ ok: true }),
    r => ({ ...r, missing: 0 }), r => ({ ...r, request: { ...r.request, qty: 24 } }),
    r => ({ ...r, workshop: { ...r.workshop, id: 'studio' } })
  ];
  const sent = intercept(t, ...corruptions.flatMap(() => [
    json(call('mill', size)), json(call('website_offer', size))
  ]));
  for (const change of corruptions) {
    const task = classroom('mill');
    const load = task.params.peers.mill;
    task.params.peers.mill = args => {
      const peer = load(args);
      const original = peer.actions.website_offer.execute;
      peer.actions.website_offer.execute = q => change(original(q));
      return peer;
    };
    await assert.rejects(task.run, /No checked offer/);
    assert(!task.events.some(e => e.evidence || (e.status === 'ok' && e.tool === 'website_offer')));
  }
  assert.equal(sent.length, corruptions.length * 2);
});

test('a summary that attempts another tool fails without running it', async t => {
  const sent = intercept(t, json(call('mill', size)), json(call('website_offer', size)), answer('Checked.'),
    json(call('studio', size)));
  const task = classroom('mill');
  await assert.rejects(task.run, /limit/);
  assert.equal(sent.length, 4);
  assert(!task.events.some(e => e.tool === 'studio'));
});

test('compatible stream accepts an empty usage trailer and a terminal stop after a complete call', async t => {
  const packets = [
    { choices: [{ index: 0, delta: { role: 'assistant', content: null }, finish_reason: null }] },
    { choices: [{ index: 0, delta: { tool_calls: [call('website_read_request')] }, finish_reason: null }] },
    { choices: [{ index: 0, finish_reason: 'stop' }] },
    { choices: [], usage: { total_tokens: 123 }, timings: {} }
  ];
  const body = 'data:\n\n' + packets.map(p => 'data: ' + JSON.stringify(p) + '\n\n').join('') + 'data: [DONE]\n\n';
  const sent = intercept(t, new Response(body, { headers: { 'Content-Type': 'Text/Event-Stream' } }), answer('Read.'));
  const task = scenario();
  assert.equal(await task.run(), 'Read.');
  assert.deepEqual(task.executed, ['request']);
  assert.equal(sent.length, 2);
});

test('streams reject a cut-off reason, changed ID, missing ID and duplicated call IDs', async t => {
  const first = call('website_read_request');
  const replies = [
    sse([{ tool_calls: [first] }, {}], 'length'),
    sse([{ tool_calls: [first] }, { tool_calls: [{ index: 0, id: 'new' }] }], 'tool_calls'),
    sse([{ tool_calls: [{ ...first, id: null }] }], 'tool_calls'),
    sse([{ tool_calls: [first, first] }], 'tool_calls')
  ];
  intercept(t, ...replies);
  for (let i = 0; i < replies.length; i++) {
    const task = scenario();
    await assert.rejects(task.run, /incomplete/);
    assert.deepEqual(task.executed, []);
  }
});

const script = readFileSync(new URL('../site/model.js', import.meta.url), 'utf8');
const originLocal = 'http://127.0.0.1:8787';
const local = { url: originLocal + '/v1', key: '', model: 'local-tool-caller' };
function modelAt(location, fetch) {
  return runInNewContext(script + '\nglobalThis.CutModel', {
    location, URL, fetch, AbortController, TextDecoder, setTimeout, clearTimeout
  });
}
test('keyless local inference is confined to one literal origin and protocol', () => {
  for (const url of ['http://localhost:8787', 'http://127.0.0.1:8788', 'https://127.0.0.1:8787',
    'https://kiranrichdad-lab.github.io', 'file:///sample/index.html']) {
    const model = modelAt(new URL(url));
    assert.equal(model.localRouter, null);
    assert.equal(model.routers.length, 4);
    assert.throws(() => model.validateConfig(local));
    assert.throws(() => model.validateConfig({ ...local, key: config.key }));
  }
  assert.equal(modelAt({ origin: originLocal, protocol: 'https:' }).localRouter, null);
});

test('same-origin llama-server completes a streamed consultation without Authorization or cookies', async () => {
  const responses = explicitReplies('studio');
  const sent = [];
  const model = modelAt(new URL(originLocal), async (url, options) => {
    sent.push({ url, options });
    return responses.shift();
  });
  assert.equal(model.localRouter, local.url);
  assert.deepEqual([...model.routers], [...CutModel.routers, local.url]);
  for (const invalid of [
    { ...local, key: config.key }, { ...local, key: null }, { ...local, key: undefined },
    { ...config, key: '' }, { ...local, model: 'bad model' }, { ...local, url: originLocal + '/else' }
  ]) await assert.rejects(model.run({ ...classroom('studio').params, config: invalid }));
  assert.equal(sent.length, 0);
  const response = await model.run({ ...classroom('studio').params, config: local });
  assert.match(response,/6 of 12.*No stock reserved/);
  assert.equal(sent.length, 4);
  for (const { url, options } of sent) {
    assert.equal(url, local.url + '/chat/completions');
    assert.equal(options.credentials, 'omit');
    assert.equal(options.redirect, 'error');
    assert(!new Headers(options.headers).has('authorization'));
    assert(!options.body.includes(config.key));
    assert.equal(JSON.parse(options.body).model, local.model);
  }
  responses.push(answer('Remote.'));
  assert.equal(await model.run(scenario().params), 'Remote.');
  assert.equal(sent.at(-1).url, config.url + '/chat/completions');
  assert.equal(sent.at(-1).options.headers.Authorization, 'Bearer ' + config.key);
});

test('unsupported stock promises never reach the teacher or coordinator during shop consultation', async t => {
  const claim='The workshop supports the requested dimensions and quantity. The workshop is ready to proceed with the job.';
  const sent=intercept(t,json(call('mill',size)),json(call('website_offer',size)),answer(claim),answer(claim),answer(claim));
  const task=classroom('mill');
  const result=await task.run();
  assert.match(result,/Model suggestion withheld.*6 of 12.*6 still needed.*No stock reserved/);
  assert.doesNotMatch(sent[3].options.body+result,/ready to proceed|supports the requested/);
  assert.equal(task.events.filter(e=>e.type==='focus' && e.status==='blocked').length,2);
  assert.match(await scenario().run(),/cannot confirm inventory/);
});

test('workshop and coordinator may suggest a focus but cannot supply the numbers', async t=>{
  const sent=intercept(t,json(call('mill',size)),json(call('website_offer',size)),answer('LAYOUT'),answer('CUTS'));
  const task=classroom('mill');
  assert.match(await task.run(),/6 of 12.*9 of 24 allowed cuts.*3 mm blade.*Shortfall: 6/);
  const response=JSON.parse(sent[3].messages.find(m=>m.role==='tool').content);
  assert.match(response.explanation,/3 in the original layout and 6 in the proposed/);
  assert.deepEqual(task.events.filter(e=>e.type==='focus' && e.status==='ok').map(e=>e.tool),['LAYOUT','CUTS']);
});
