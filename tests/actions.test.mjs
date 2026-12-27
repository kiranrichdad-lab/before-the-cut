import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import '../site/geometry.js';
import '../site/engine.js';
import '../site/model.js';
import '../site/actions.js';

const origin = 'https://sample.invalid';
const size = { w: 150, h: 200, qty: 12 };
function fixtures({ selected = ['mill', 'studio'], request = size } = {}) {
  const read = (id, name) => {
    const dir = id === 'school' ? '' : 'peers/' + id + '/';
    const text = readFileSync(new URL('../site/' + dir + name, import.meta.url), 'utf8');
    return JSON.parse(text.replaceAll('__ORIGIN__', origin).replaceAll('__BASE__', origin + '/demo'));
  };
  const site = id => ({
    manifest: read(id, 'agent-manifest.json'), network: read(id, id + '.network.json'), links: read(id, 'links.json')
  });
  const school = site('school');
  const sites = Object.fromEntries(selected.map(id => [id, site(id)]));
  const doc = CutEngine.plan(school, sites, { ...request, material: 'Birch ply', thickness: 6 });
  return { school, sites, doc };
}

test('the read actions match published contracts and produce bounded replay evidence without I/O', t => {
  const fetch = t.mock.method(globalThis, 'fetch', () => { throw Error('Unexpected request'); });
  const state = fixtures();
  const before = structuredClone(state);
  const { actions, front, network } = CutActions.create(state);
  assert.equal(front, 'coordinator');
  assert.equal(network, state.school.network);
  assert.deepEqual(Object.keys(actions).sort(), state.school.manifest.actions.agentTools.map(s => 'website_' + s).sort());
  const request = actions.website_read_request.execute({});
  assert.deepEqual(request.approvedWorkshops, ['mill', 'studio']);
  assert.deepEqual(request.request, state.doc.request);
  for (const tool of [actions.website_read_plan, actions.website_find_panels]) {
    const result = tool.execute({});
    assert(result.ok && result.simulation);
    for (const field of ['total', 'baseline', 'missing', 'cuts', 'baseCuts', 'changes']) {
      assert.equal(result[field], state.doc.result[field]);
    }
    assert.equal(result.total, result.workshops.reduce((n, s) => n + s.assigned, 0));
    assert.equal(result.cuts, result.workshops.reduce((n, s) => n + s.cuts, 0));
    assert.equal(result.layoutsChecked, 4);
    assert(JSON.stringify(result).length < 2500);
  }
  assert.deepEqual(state, before);
  assert.equal(fetch.mock.callCount(), 0);
});

test('without consent the coordinator can still read the request but cannot evaluate workshops', () => {
  const state = fixtures({ selected: [] });
  const { actions, peers } = CutActions.create(state);
  const read = actions.website_read_request.execute();
  assert.equal(read.ok, true);
  assert.deepEqual(read.approvedWorkshops, []);
  assert.deepEqual(read.excluded, ['mill', 'studio']);
  assert.equal(actions.website_read_plan.execute().ok, false);
  assert.equal(actions.website_find_panels.execute().ok, false);
  assert.equal(actions.website_try_size.execute(size).ok, false);
  assert.equal(peers.mill(size), null);
  state.sites.mill = fixtures().sites.mill;
  assert.equal(peers.mill(size), null, 'No new grants during an active turn');
});

test('peer and offer handlers independently bind exact dimensions and current workshop approval', () => {
  const state = fixtures({ selected: ['mill'] });
  const { actions, peers } = CutActions.create(state);
  assert.equal(peers.studio(size), null);
  assert.deepEqual(actions.website_find_panels.execute().excluded, ['studio']);
  const grant = peers.mill(size);
  assert.equal(grant.front, 'mill_planner');
  assert.deepEqual(Object.keys(grant.actions), ['website_offer']);
  const execute = grant.actions.website_offer.execute;
  const offer = execute(size);
  assert(offer.ok);
  assert.equal(offer.workshop.id, 'mill');
  assert.equal(offer.total, state.doc.result.total);
  for (const outOfScope of [{ ...size, qty: 3 }, { ...size, w: 151 }, { ...size, h: '200' },
    { ...size, destination: 'unapproved' }, null, {}, Object.create(size)]) {
    assert.equal(peers.mill(outOfScope), null);
    assert.equal(execute(outOfScope).ok, false);
  }
  delete state.sites.mill;
  assert.equal(peers.mill(size), null);
  assert.equal(execute(size).ok, false);
  assert.equal(actions.website_read_plan.execute().ok, false);
});

test('stock, binding and brief changes invalidate grants, including cancelled turns', () => {
  for (const mutate of [
    f => f.doc.request.qty++, f => f.sites.mill.network.metadata.stock.version++,
    f => f.school.links.networks.school.mill += '/other',
    f => f.sites.mill = structuredClone(f.sites.mill)
  ]) {
    const state = fixtures();
    const { peers } = CutActions.create(state);
    const grant = peers.mill(size);
    mutate(state);
    assert.equal(grant.actions.website_offer.execute(size).ok, false);
    assert.equal(peers.mill(size), null);
  }
  const { actions, peers } = CutActions.create(fixtures());
  const controller = new AbortController();
  const grant = peers.mill(size, controller.signal);
  controller.abort();
  assert.equal(grant.actions.website_offer.execute(size).ok, false);
  assert.equal(actions.website_try_size.execute(size, controller.signal).ok, false);
});

test('invalid peer definitions are excluded even if an engine-only policy was valid', () => {
  const state = fixtures();
  state.sites.mill.network.tools[0].allow = { sly_data: true };
  const { peers, actions } = CutActions.create(state);
  assert.equal(peers.mill(size), null);
  assert.equal(actions.website_read_plan.execute().ok, false);
  const fresh = actions.website_find_panels.execute();
  assert(fresh.ok);
  assert.deepEqual(fresh.workshops.map(o => o.id), ['studio']);
  assert.equal(actions.website_read_plan.execute().total, fresh.total);
});

test('manifest and tool catalog must agree on read-only permissions', () => {
  const state = fixtures();
  state.sites.studio.manifest.actions.effects.offer = 'write';
  const { peers, actions } = CutActions.create(state);
  assert.equal(peers.studio(size), null);
  assert.equal(peers.mill(size).actions.website_offer.effect, 'read');
  assert(Object.values(actions).every(a => a.effect === 'read'));
  state.school.manifest.actions.agentTools = ['find_panels'];
  assert.throws(() => CutActions.create(state), /read-only/);
});

test('an altered result is refused, recomputation cannot silently mutate a displayed plan', () => {
  const state = fixtures();
  state.doc.result.total = 999;
  const { actions } = CutActions.create(state);
  assert.equal(actions.website_read_plan.execute().ok, false);
  assert.equal(actions.website_find_panels.execute().total, 12);
  assert.equal(actions.website_read_plan.execute().total, 12);
  assert.equal(state.doc.result.total, 999);
});

test('hypothetical comparisons use integer bounds, separate computed evidence and never edit the plan', () => {
  const state = fixtures();
  const before = structuredClone(state.doc);
  const { actions } = CutActions.create(state);
  const compare = actions.website_try_size.execute;
  for (const invalid of [{ ...size, qty: 0 }, { ...size, qty: 61 }, { ...size, w: 49 }, { ...size, h: 1201 },
    { ...size, h: 50.5 }, { ...size, w: '150' }, { ...size, material: 'other' }]) {
    assert.equal(compare(invalid).ok, false);
  }
  const trial = compare({ w: 1200, h: 1200, qty: 4 });
  assert.equal(trial.ok, true);
  assert.equal(trial.applied, false);
  assert.deepEqual([trial.total, trial.missing], [0, 4]);
  assert.deepEqual(trial.current.request, state.doc.request);
  assert.equal(trial.current.total, 12);
  assert.equal(actions.website_read_plan.execute().total, 12);
  assert.deepEqual(state.doc, before);
});

test('published results do not forward unverified revisions, unknown brief fields or imported notes', () => {
  const state = fixtures();
  state.doc.request.internal = 'private-value';
  state.doc.alternative = { request: state.doc.request, total: 999 };
  state.doc.events.push({ detail: 'private-value' });
  const { actions, peers } = CutActions.create(state);
  assert.equal(actions.website_read_plan.execute().ok, false);
  const plan = actions.website_find_panels.execute();
  assert(plan.ok);
  assert.equal(plan.alternative, null);
  const packet = [plan, actions.website_find_panels.execute(), actions.website_read_request.execute(),
    actions.website_try_size.execute(size), peers.mill(size).actions.website_offer.execute(size)];
  assert(!JSON.stringify(packet).includes('private-value'));
  assert.equal(actions.website_read_plan.execute({ unnecessary: 'private-value' }).ok, false);
});

test('model protocol can delegate to a checked peer and consult the verifier in a single turn', async t => {
  const state = fixtures();
  const before = structuredClone(state);
  const tool = (name, args, id) => ({ type: 'function', id, function: { name, arguments: JSON.stringify(args) } });
  const transcript = [
    [tool('website_read_request', {}, 'read')],
    [tool('mill', size, 'offer'), tool('verifier', { request: 'Check a larger panel.' }, 'check')],
    [tool('website_offer', size, 'layout')], 'The workshop provided capacities.',
    [tool('website_try_size', { ...size, h: 1200 }, 'size')], 'The hypothetical panel is too tall.',
    'Both checks have finished.'
  ];
  const bodies = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    bodies.push(JSON.parse(options.body));
    const reply = transcript.shift();
    const text = typeof reply === 'string';
    const message = text ? { content: reply } : { content: null, tool_calls: reply };
    return Response.json({ choices: [{ message, finish_reason: text ? 'stop' : 'tool_calls' }] });
  });
  const reply = await CutModel.run({
    ...CutActions.create(state), request: 'Ask the mill and review a larger panel.',
    config: { key: 'offline-fixture-only', url: CutModel.routers[0], model: 'gpt-4.1-mini' }
  });
  assert.equal(reply, 'Both checks have finished.');
  assert.equal(bodies.length, 7);
  const [shop, trial] = bodies.at(-1).messages.slice(-2).map(m => JSON.parse(m.content));
  assert.equal(shop.offer.workshop.id, 'mill');
  assert.equal(trial.evidence.kind, 'hypothetical');
  assert.equal(trial.evidence.total, 0);
  assert.deepEqual(state, before);
});
