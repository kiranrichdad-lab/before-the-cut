import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import '../site/geometry.js';
import '../site/engine.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const run = (...args) => spawnSync(process.execPath, ['tools/verify.mjs', ...args],
  { cwd: root, encoding: 'utf8', timeout: 5000 });
const refs = ['--peers', 'site/peers'];
const q = {w: 150, h: 200, qty: 12, material: 'Birch ply', thickness: 6};
function site(id) {
  const dir = id === 'school' ? 'site' : 'site/peers/' + id;
  const read = file => JSON.parse(readFileSync(join(root, dir, file), 'utf8')
    .replaceAll('__BASE__', 'https://example.test').replaceAll('__ORIGIN__', 'https://example.test'));
  return { manifest: read('agent-manifest.json'), network: read(id + '.network.json'), links: read('links.json') };
}
const school = site('school');
const peers = () => ({mill: site('mill'), studio: site('studio')});
const plan = (sites = peers(), brief = q) => JSON.parse(JSON.stringify(CutEngine.plan(school, sites, brief)));
function checker(t) {
  const directory = mkdtempSync(join(tmpdir(), 'before-the-cut-'));
  t.after(() => rmSync(directory, {recursive: true, force: true}));
  const path = join(directory, 'sample handoff.json');
  return (value, ...options) => {
    writeFileSync(path, typeof value === 'string' ? value : JSON.stringify(value));
    return run(path, ...options);
  };
}
function accept(r, output) {
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, output);
}
function reject(r, error = /Audit failed/) {
  assert.equal(r.status, 1, r.stdout);
  assert.match(r.stderr, error);
}

test('CLI accepts a real export and matches local workshop definitions on request', t => {
  const audit = checker(t), doc = plan();
  accept(audit(doc), /12\/12 panels, 6 before replanning, 0 missing/);
  accept(audit(doc, ...refs), /Matched to local stock/);
  reject(audit(doc, '--peers', 'tests'), /readable JSON/);
});

test('partial fulfilment, excluded peers, material mismatch and short allocations are valid', t => {
  const audit = checker(t), sites = peers();
  accept(audit(plan({mill: sites.mill}), ...refs), /6\/12 panels/);
  accept(audit(plan({}, q)), /0\/12 panels/);
  accept(audit(plan(sites, {...q, thickness: 9}), ...refs), /0\/12 panels/);
  accept(audit(plan(sites, {...q, qty: 1}), ...refs), /1\/1 panels/);
  sites.mill.network.metadata.stock.rotate = false;
  accept(audit(plan(sites)), /9\/12 panels/);
  sites.studio.network.metadata.policy.cutBudget = 3;
  accept(audit(plan(sites)), /3\/12 panels/);
});

test('a comparison snapshot catches coherent stock and policy edits', t => {
  const audit = checker(t);
  for (const change of [m => m.stock.version++, m => m.stock.h--, m => m.policy.flexMm++]) {
    const sites = peers();
    change(sites.mill.network.metadata);
    const doc = plan(sites);
    accept(audit(doc), /No external stock comparison/);
    reject(audit(doc, ...refs), /differs from the local reference/);
  }
});

test('tampered geometry, policies, omissions and totals fail closed', t => {
  const audit = checker(t);
  for (const edit of [
    d => d.format = 'before-the-cut/2',
    d => d.request.qty++,
    d => d.offers[0].stock.version++,
    d => d.offers[0].stock.kerf = 0,
    d => d.offers[0].policy.cutBudget = 3,
    d => d.offers[1].policy.flexMm = 51,
    d => d.offers[0].plans[1].sequence[0].x++,
    d => d.offers[1].plans[0].jobs[0].h--,
    d => d.offers[0].plans.pop(),
    d => d.offers[1].plans[1].panels.splice(0, 1),
    d => d.offers[0] = d.offers[1],
    d => d.offers.pop(),
    d => d.result.total--,
    d => d.result.baseline++,
    d => d.result.allocations[0].count++,
    d => d.result.allocations[0].usedCuts--,
    d => d.result.allocations[1].plan.sequence.reverse(),
  ]) {
    const doc = plan();
    edit(doc);
    reject(audit(doc));
  }
  const unsafe = plan();
  unsafe.offers[0].stock.id = '../outside';
  reject(audit(unsafe, ...refs), /Unknown, duplicate or missing workshop/);
});

test('audit checks smaller proposal separately against workshop size limits', t => {
  const audit = checker(t), sites = peers();
  for (const peer of Object.values(sites)) peer.network.metadata.stock.kerf = 4;
  const doc = plan(sites);
  assert.equal(doc.alternative.total, 12);
  assert.deepEqual([doc.alternative.request.h,doc.alternative.delta,doc.alternative.cuts],[199,1,18]);
  accept(audit(doc), /8\/12 panels/);
  const older = structuredClone(doc);
  delete older.alternative.cuts;
  older.alternative.delta=10;
  older.alternative.request.h=190;
  accept(audit(older), /8\/12 panels/);
  for (const edit of [
    d => d.alternative.total++,
    d => d.alternative.cuts++,
    d => d.alternative.delta=1.5,
    d => d.alternative.delta=0,
    d => d.alternative.delta=51,
    d => d.alternative.request.w--,
    d => d.alternative.participants.pop(),
    d => d.offers[0].policy.flexMm = 0,
  ]) {
    const copy = structuredClone(doc);
    edit(copy);
    reject(audit(copy), /proposal|proposed/);
  }
});

test('wrong arguments and malformed or oversized inputs get predictable exit codes', t => {
  const audit = checker(t);
  accept(run('--help'), /Usage/);
  for (const args of [[], ['--peers'], ['test.json', '--peers'], ['test.json', '--unknown', 'dir']]) {
    assert.equal(run(...args).status, 2);
  }
  reject(run('site'), /readable JSON/);
  reject(audit(null), /Unsupported/);
  reject(audit(' '.repeat(1048576) + '{}'), /readable JSON/);
  const r = audit('{private-text-never-echo');
  reject(r, /readable JSON/);
  assert.doesNotMatch(r.stderr, /private-text/);
});
