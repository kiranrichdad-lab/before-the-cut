// Offline audit. Read JSON as data only, using the local geometry library
// without the UI, graph interpreter, model router or workshop scripts.
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual as equal } from 'node:util';
import '../site/geometry.js';

const usage = 'Usage: node tools/verify.mjs handoff.json [--peers site/peers]';
const workshops = ['mill', 'studio'];
class AuditError extends Error {}
function check(condition, message) {
  if (!condition) throw new AuditError(message);
}
function read(path, label) {
  try {
    const info = statSync(path);
    if (info.isFile() && info.size <= 1048576) return JSON.parse(readFileSync(path, 'utf8'));
  } catch { /* Do not echo input fragments or paths in diagnostics. */ }
  throw new AuditError('Expected a readable JSON file up to 1 MiB for ' + label + '.');
}
function inRange(value, min, max) {
  return Number.isInteger(value) && value >= min && value <= max;
}

// Derive the longest offer each shop can make with its declared cut limit.
// A single cut may finish more than one panel.
function expected({stock, policy}, q) {
  return CutMath.plans(stock, q).map(plan => {
    const endCuts = plan.endCuts.filter(n => n <= policy.cutBudget);
    const capacity = endCuts.length, cuts = endCuts.at(-1) ?? plan.jobCuts;
    return {...plan, cuts, capacity, endCuts,
      panels: plan.panels.slice(0, capacity), sequence: plan.sequence.slice(0, cuts)};
  });
}

function auditAlternative(alt, q, offers, total) {
  if (alt == null) return;
  const d = alt.delta;
  check(inRange(d, 1, 50) &&
    ['w', 'h'].some(k => q[k]-d >= 50 && equal(alt.request, {...q, [k]: q[k] - d})),
    'Invalid proposed change of panel size.');
  const eligible = offers.filter(o => o.policy.flexMm >= d)
    .map(o => ({stock: o.stock, plans: expected(o, alt.request)}));
  const trial = CutMath.allocate(eligible, alt.request);
  const ids = trial.allocations.filter(a => a.count > 0).map(a => a.stock.id);
  // Existing version-one handoffs may predate the alternative cut count.
  check(trial.total > total && trial.total === alt.total && equal(ids, alt.participants) &&
    (!Object.hasOwn(alt,'cuts') || alt.cuts===trial.cuts),
    'The smaller proposal is unsupported by the eligible workshops.');
}

function audit(doc, peers) {
  check(doc?.format === 'before-the-cut/1', 'Unsupported handoff format.');
  const {request: q, offers, blocked} = doc;
  check(q?.material === 'Birch ply' && [6, 9, 12].includes(q.thickness), 'Unsupported brief.');
  check(Array.isArray(offers) && Array.isArray(blocked) && offers.length + blocked.length === 2,
    'Account for both workshops, including any exclusions.');
  const ids = [...offers.map(o => o?.stock?.id), ...blocked.map(o => o?.id)];
  check(workshops.every(id => ids.includes(id)), 'Unknown, duplicate or missing workshop.');
  for (const {stock, policy, plans} of offers) {
    const id = stock.id;
    check(inRange(policy?.cutBudget, 3, 150) && inRange(policy.flexMm, 0, 50),
      id + ' has invalid limits.');
    if (peers) {
      const ref = read(join(peers, id, id + '.network.json'), id).metadata;
      check(equal(stock, ref?.stock) && equal(policy, ref?.policy),
        id + ' stock, revision or policy differs from the local reference.');
    }
    check(equal(plans, expected({stock, policy}, q)),
      id + ' layouts or cut sequences differ from the permitted offers.');
  }
  // allocate independently replays every recorded cut before optimizing.
  const result = CutMath.allocate(offers, q);
  check(equal(result, doc.result), 'Allocation, cut counts, baseline or totals differ.');
  auditAlternative(doc.alternative, q, offers, result.total);
  console.log('Consistent snapshot. ' + result.total + '/' + q.qty + ' panels, ' +
    result.baseline + ' before replanning, ' + result.missing + ' missing, ' + result.cuts + ' cuts.');
  const comparison = offers.length === 0 ? 'No stock to compare.' :
    peers ? 'Matched to local stock and policy files.' : 'No external stock comparison.';
  console.log('Workshop offers checked: ' + offers.length + '. ' + comparison);
}

const args = process.argv.slice(2);
if (args.length === 1 && args[0] === '--help') {
  console.log(usage);
} else if (!args[0] || args[0].startsWith('--') ||
    !(args.length === 1 || (args.length === 3 && args[1] === '--peers' && args[2]))) {
  console.error(usage);
  process.exitCode = 2;
} else {
  try {
    audit(read(args[0], 'the handoff'), args[2]);
  } catch (e) {
    const reason = e instanceof AuditError || e instanceof RangeError ? e.message : 'Malformed handoff.';
    console.error('Audit failed. ' + reason);
    process.exitCode = 1;
  }
}
