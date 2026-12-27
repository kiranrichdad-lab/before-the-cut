/*
 * Before the Cut | rectangular offer protocol v1, all measurements in integer mm.
 * Standalone, deterministic and dependency-free. No DOM or network access.
 *
 * Scope: two equal existing parts in a row. Keep their existing orientation,
 * or turn both by 90 degrees with permission. Extra panels may turn in plane.
 * Each spare strip uses one uniform grid. No claim of global optimality.
 * A witness describes area and full-width splits, not machine instructions.
 */
(() => {
  'use strict';
  const own = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);
  const integer = (v, lo, hi) => Number.isSafeInteger(v) && v >= lo && v <= hi;
  const object = v => v !== null && typeof v === 'object' && !Array.isArray(v);
  const insist = (condition, reason) => {
    if (!condition) throw new RangeError(reason);
  };
  const rect = (x, y, w, h) => ({ x, y, w, h });
  const same = (a, b) => object(a) && object(b) &&
    ['x','y','w','h'].every(k => own(a, k) && a[k] === b[k]);
  function material(p) {
    insist(typeof p.material === 'string' && p.material.length <= 64 &&
      p.material.trim().length > 0 && !/[\u0000-\u001f\u007f]/.test(p.material), 'Invalid material name.');
    insist(integer(p.thickness, 1, 100), 'Thickness must be 1 to 100 mm.');
  }
  function checkRequest(q) {
    insist(object(q) && integer(q.w, 50, 1200) && integer(q.h, 50, 1200),
      'Panel dimensions must be whole millimetres from 50 to 1200.');
    insist(integer(q.qty, 1, 60), 'Request 1 to 60 whole panels.');
    material(q);
  }
  function checkStock(s) {
    insist(object(s) && typeof s.id === 'string' && /^[A-Za-z0-9_.-]{1,64}$/.test(s.id),
      'Invalid workshop identifier.');
    insist(integer(s.version, 1, Number.MAX_SAFE_INTEGER), 'Invalid workshop version.');
    insist(integer(s.w, 250, 2400) && integer(s.h, 250, 2400),
      'Sheet dimensions must be 250 to 2400 mm.');
    insist(integer(s.jobW, 50, 2400) && integer(s.jobH, 50, 2400),
      'Existing job dimensions must be 50 to 2400 mm.');
    insist(integer(s.kerf, 1, 8), 'Cut width must be 1 to 8 mm.');
    insist(typeof s.rotate === 'boolean', 'Set the workshop rotation policy.');
    material(s);
  }
  // Explicit input binding catches stale plans even when a publisher forgets
  // to advance a version. This is a comparison, not a signature or identity.
  function binding(s, q) {
    return JSON.stringify([1, s.id, s.version, s.w, s.h, s.jobW, s.jobH, s.kerf,
      s.rotate, s.material, s.thickness, q.w, q.h, q.qty, q.material, q.thickness]);
  }
  const compatible = (s, q) => s.material === q.material && s.thickness === q.thickness;
  const canTake = (span, take, k) => take === span || take + k <= span;
  const feasible = (s, w, h) => canTake(s.w, 2*w + s.kerf, s.kerf) && canTake(s.h, h, s.kerf);

  // Return the near-side piece and offcut. A flush edge needs no kerf.
  function take(r, axis, amount, k, sequence) {
    const across = axis === 'x';
    const dimension = across ? 'w' : 'h';
    if (amount === r[dimension]) return [r, null];
    insist(canTake(r[dimension], amount, k), 'Insufficient room for a separating cut.');
    const line = { ...r, axis };
    line[axis] += amount;
    line[dimension] = k;
    sequence.push(line);
    const rest = { ...r };
    rest[axis] += amount + k;
    rest[dimension] -= amount + k;
    return [{ ...r, [dimension]: amount }, rest[dimension] > 0 ? rest : null];
  }

  // For n pieces either the last edge is flush or a final cut also has to fit.
  function fit(span, length, k) {
    const n = Math.floor(span / (length + k));
    return n + Number(span - n * (length + k) === length);
  }
  function grid(r, q, k) {
    let best = null;
    for (const [pw, ph] of [[q.w, q.h], [q.h, q.w]]) {
      const cols = fit(r.w, pw, k), rows = fit(r.h, ph, k);
      const count = Math.min(cols * rows, q.qty);
      if (!count) continue;
      // Both row-major and column-major division are realizable guillotine
      // patterns. Prefer the shorter cut sequence when the yield is tied.
      for (const rowFirst of [true, false]) {
        const sequence = [], ends = [], pieces = [];
        let tail = r;
        const perLine = rowFirst ? cols : rows;
        while (pieces.length < count) {
          let band;
          [band, tail] = take(tail, rowFirst ? 'y' : 'x', rowFirst ? ph : pw, k, sequence);
          for (let i = 0; i < perLine && pieces.length < count; i++) {
            let piece;
            [piece, band] = take(band, rowFirst ? 'x' : 'y', rowFirst ? pw : ph, k, sequence);
            pieces.push(piece);
            ends.push(sequence.length);
          }
        }
        if (!best || count > best.pieces.length ||
            (count === best.pieces.length && sequence.length < best.sequence.length)) {
          best = { sequence, ends, pieces };
        }
      }
    }
    return best;
  }
  function make(s, q, rotated) {
    const w = rotated ? s.jobH : s.jobW, h = rotated ? s.jobW : s.jobH, k = s.kerf;
    const sequence = [], panels = [], endCuts = [];
    let block = rect(0, 0, s.w, s.h), strip, secondary;
    const width = 2*w + k;
    if (rotated) {
      [block, strip] = take(block, 'y', h, k, sequence);
      [block, secondary] = take(block, 'x', width, k, sequence);
    } else {
      [block, strip] = take(block, 'x', width, k, sequence);
      [block, secondary] = take(block, 'y', h, k, sequence);
    }
    const jobs = take(block, 'x', w, k, sequence);
    const jobCuts = sequence.length;
    const spares = [strip, secondary].filter(Boolean);
    const grids = spares.map(r => grid(r, q, k)).filter(Boolean)
      .sort((a, b) => b.pieces.length - a.pieces.length || a.sequence.length - b.sequence.length);
    for (const g of grids) {
      const n = Math.min(q.qty - panels.length, g.pieces.length);
      if (n === 0) break;
      const offset = sequence.length;
      for (let i = 0; i < n; i++) {
        panels.push(g.pieces[i]);
        endCuts.push(offset + g.ends[i]);
      }
      sequence.push(...g.sequence.slice(0, g.ends[n-1]));
    }
    return {
      id: rotated ? 'rotated' : 'original', stockId: s.id, version: s.version,
      binding: binding(s, q), rotated, kerf: k, jobs, strip, spares, panels,
      capacity: panels.length, cuts: sequence.length, sequence, jobCuts, endCuts
    };
  }
  function plans(stock, request) {
    checkStock(stock);
    checkRequest(request);
    if (!compatible(stock, request) || !feasible(stock, stock.jobW, stock.jobH)) return [];
    const out = [make(stock, request, false)];
    if (stock.rotate && feasible(stock, stock.jobH, stock.jobW)) {
      out.push(make(stock, request, true));
    }
    return out;
  }

  // Independent verifier. Replay each proposed kerf through one currently
  // uncut leaf, rather than calling the planner or trusting its panel count.
  function replay(leaves, cut, kerf) {
    insist(object(cut) && (cut.axis === 'x' || cut.axis === 'y') &&
      integer(cut.x, 0, 2400) && integer(cut.y, 0, 2400) &&
      integer(cut.w, 1, 2400) && integer(cut.h, 1, 2400), 'Malformed cut.');
    const vertical = cut.axis === 'x';
    const i = leaves.findIndex(r => vertical ?
      cut.w === kerf && cut.y === r.y && cut.h === r.h && cut.x > r.x && cut.x + kerf <= r.x + r.w :
      cut.h === kerf && cut.x === r.x && cut.w === r.w && cut.y > r.y && cut.y + kerf <= r.y + r.h);
    insist(i >= 0, 'Cut crosses an existing edge, misses its strip, or has the wrong kerf.');
    const r = leaves[i], x2 = cut.x + cut.w, y2 = cut.y + cut.h;
    const near = vertical ? rect(r.x, r.y, cut.x-r.x, r.h) : rect(r.x, r.y, r.w, cut.y-r.y);
    const far = vertical ? rect(x2, r.y, r.x+r.w-x2, r.h) : rect(r.x, y2, r.w, r.y+r.h-y2);
    leaves.splice(i, 1, near);
    if (far.w && far.h) leaves.push(far);
  }
  function claim(leaves, piece, what) {
    const i = leaves.findIndex(r => same(piece, r));
    insist(i >= 0, what + ' is not a distinct, fully separated rectangle.');
    leaves.splice(i, 1);
  }
  function verify(s, q, p) {
    try {
      checkStock(s);
      checkRequest(q);
      insist(compatible(s, q), 'Material or thickness does not match.');
      insist(object(p) && p.stockId === s.id && p.version === s.version,
        'Stale version or wrong workshop.');
      insist(p.binding === binding(s, q) && p.kerf === s.kerf,
        'Offer does not match current stock, policy, cut width or request.');
      insist(typeof p.rotated === 'boolean' && p.id === (p.rotated ? 'rotated' : 'original'),
        'Unrecognized plan type.');
      insist(!p.rotated || s.rotate, 'Workshop rotation is locked.');
      insist(feasible(s, s.jobW, s.jobH), 'The original jobs do not fit.');
      const w = p.rotated ? s.jobH : s.jobW, h = p.rotated ? s.jobW : s.jobH, k = s.kerf;
      insist(Array.isArray(p.jobs) && p.jobs.length === 2 &&
        same(p.jobs[0], rect(0, 0, w, h)) && same(p.jobs[1], rect(w+k, 0, w, h)),
        'Existing jobs changed dimensions, location or orientation.');
      insist(integer(p.capacity, 0, q.qty) && Array.isArray(p.panels) &&
        p.panels.length === p.capacity && Array.isArray(p.endCuts) &&
        p.endCuts.length === p.capacity, 'Panel count does not match the witness.');
      insist(integer(p.jobCuts, 1, 3) && integer(p.cuts, p.jobCuts, p.jobCuts + 2*p.capacity) &&
        Array.isArray(p.sequence) && p.sequence.length === p.cuts, 'Invalid cut count.');
      const leaves = [rect(0, 0, s.w, s.h)];
      let cursor = 0;
      while (cursor < p.jobCuts) replay(leaves, p.sequence[cursor++], k);
      for (const j of p.jobs) claim(leaves, j, 'Existing job');
      const rightX = 2*w + 2*k, belowY = h + k;
      const right = rect(rightX, 0, s.w-rightX, p.rotated ? h : s.h);
      const below = rect(0, belowY, p.rotated ? s.w : 2*w + k, s.h-belowY);
      const first = p.rotated ? below : right;
      const expected = (p.rotated ? [below, right] : [right, below]).filter(r => r.w > 0 && r.h > 0);
      insist((first.w > 0 && first.h > 0 ? same(p.strip, first) : p.strip === null) &&
        Array.isArray(p.spares) && p.spares.length === expected.length &&
        leaves.length === expected.length && expected.every((r,i) =>
          same(p.spares[i], r) && leaves.some(l => same(l,r))), 'Spare geometry disagrees with the job cuts.');
      for (let i = 0; i < p.capacity; i++) {
        const b = p.panels[i], end = p.endCuts[i];
        insist(object(b) && ((b.w === q.w && b.h === q.h) || (b.w === q.h && b.h === q.w)),
          'A panel has the wrong dimensions.');
        insist(integer(end, cursor, p.cuts), 'Invalid partial cut count.');
        while (cursor < end) replay(leaves, p.sequence[cursor++], k);
        claim(leaves, b, 'Panel ' + (i+1));
      }
      insist(cursor === p.cuts, 'Unused cuts follow the final panel.');
      return {ok:true, errors:[]};
    } catch (e) {
      return {ok:false, errors:[e.message || 'Invalid offer.']};
    }
  }

  // Bounded dynamic programming over workshop offers. At equal quantity, use
  // the fewest changed orders, then the fewest cuts, then the fewest pickups.
  function select(entries, q, originalOnly) {
    let states = new Map([[0, {changes:0, cuts:0, pickups:0, choices:[]}]]);
    for (const e of entries) {
      const next = new Map();
      for (const [n, prev] of states) {
        for (const p of (originalOnly ? [e.base] : e.options)) {
          const limit = Math.min(q.qty - n, p.capacity);
          for (let count = 0; count <= limit; count++) {
            if (count === 0 && p.rotated) continue;
            const usedCuts = count ? p.endCuts[count-1] : p.jobCuts;
            const changes = prev.changes + Number(p.rotated);
            const cuts = prev.cuts + usedCuts;
            const pickups = prev.pickups + Number(count > 0);
            const best = next.get(n+count);
            if (!best || changes < best.changes || (changes === best.changes &&
                (cuts < best.cuts || (cuts === best.cuts && pickups < best.pickups)))) {
              next.set(n+count, {changes, cuts, pickups,
                choices:prev.choices.concat({plan:p, count, usedCuts})});
            }
          }
        }
      }
      states = next;
    }
    const total = Math.max(...states.keys());
    return {total, ...states.get(total)};
  }
  function allocate(offers, request) {
    checkRequest(request);
    insist(Array.isArray(offers) && offers.length <= 16, 'Supply at most 16 workshop offers.');
    const entries = [], ids = new Set();
    for (const offer of offers) {
      insist(object(offer) && Array.isArray(offer.plans) && offer.plans.length <= 2, 'Invalid offer.');
      const { stock, plans:options } = offer;
      checkStock(stock);
      insist(!ids.has(stock.id), 'Duplicate workshop offer.');
      ids.add(stock.id);
      if (options.length === 0) continue;
      for (const p of options) {
        const result = verify(stock, request, p);
        insist(result.ok, result.errors.join(' '));
      }
      const base = options.find(p => !p.rotated);
      insist(base && new Set(options.map(p => p.id)).size === options.length,
        'Require a single original plan and at most one alternative.');
      entries.push({stock, options, base});
    }
    const planned = select(entries, request, false);
    const fixed = select(entries, request, true);
    return {
      total:planned.total, baseline:fixed.total, missing:request.qty - planned.total,
      cuts:planned.cuts, baseCuts:fixed.cuts, changes:planned.changes,
      allocations:entries.map(({stock, base}, i) => ({
        stock, ...planned.choices[i], base,
        baseCount:fixed.choices[i].count, baseCuts:fixed.choices[i].usedCuts
      }))
    };
  }
  globalThis.CutMath = Object.freeze({ plans, verify, allocate });
})();
