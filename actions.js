/* Before the Cut. Read-only action registry for one question. No I/O, UI
 * writes or ambient access to credentials. The caller supplies only the
 * bundled workshops or explicitly approved public definitions.
 */
(() => {
  'use strict';
  const ids = ['mill', 'studio'];
  const dims = ['w', 'h', 'qty'];
  const empty = { type: 'object', properties: {}, additionalProperties: false };
  const dimensions = {
    type: 'object', additionalProperties: false, required: [...dims],
    properties: {
      w: { type: 'integer', minimum: 50, maximum: 1200, description: 'Panel width in millimetres.' },
      h: { type: 'integer', minimum: 50, maximum: 1200, description: 'Panel height in millimetres.' },
      qty: { type: 'integer', minimum: 1, maximum: 60, description: 'Panel count.' }
    }
  };
  const blocked = reason => ({ ok: false, reason });
  const fields = (args, keys) => args !== null && typeof args === 'object' && !Array.isArray(args) &&
    Object.keys(args).length === keys.length && keys.every(k => Object.hasOwn(args, k));
  const brief = ({ w, h, qty, material, thickness }) => ({ w, h, qty, material, thickness });
  const same = (a, b) => dims.every(k => a[k] === b[k]);
  const permission = 'No approved workshop is available. Choose workshops or restore the sample.';
  const stale = 'The current plan could not be verified. Run a fresh comparison.';

  function describe(offer, allocation) {
    const { stock, policy, reason, plans } = offer;
    return {
      id: stock.id, name: CutEngine.label(stock.id), revision: stock.version,
      sheetMm: [stock.w, stock.h], twoExistingJobsMmEach: [stock.jobW, stock.jobH],
      kerfMm: stock.kerf, cutLimit: policy.cutBudget, reason,
      layouts: plans.map(p => ({ orientation: p.id, capacity: p.capacity, cutsAtCapacity: p.cuts })),
      assigned: allocation?.count ?? 0, originalAssigned: allocation?.baseCount ?? 0,
      selected: allocation?.plan.id ?? null, cuts: allocation?.usedCuts ?? 0
    };
  }

  // Emit only allowlisted evidence. Never forward raw documents, private fields,
  // publisher-provided prompts, imported annotations or exception messages.
  function report(plan, available, kind) {
    const result = CutEngine.recheck(plan, available);
    const { total, baseline, missing, cuts, baseCuts, changes } = result;
    const alternative = plan.alternative;
    return {
      ok: true, kind, simulation: true, request: brief(plan.request),
      total, baseline, missing, cuts, baseCuts, changes,
      layoutsChecked: plan.offers.reduce((sum, o) => sum + o.plans.length, 0),
      workshops: plan.offers.map(o => describe(o, result.allocations.find(a => a.stock.id === o.stock.id))),
      excluded: ids.filter(id => !plan.offers.some(o => o.stock.id === id)),
      alternative: alternative ? {
        request: brief(alternative.request), total: alternative.total, approvalRequired: true
      } : null
    };
  }

  function validateSite(site, id) {
    CutEngine.validateSite(site, id);
    CutModel.validate(site.network, site.manifest.networks[0].front_man);
    const catalog = site.manifest.actions;
    const tools = site.network.tools.filter(t => t.toolbox).map(t => t.name.slice('website_'.length));
    if (!Array.isArray(catalog?.agentTools) || catalog.agentTools.length !== tools.length ||
        !tools.every(t => catalog.agentTools.includes(t) && catalog.effects?.[t] === 'read')) {
      throw new Error('The published actions must match the read-only tools.');
    }
    return site;
  }

  function create({ school, sites = {}, doc }) {
    validateSite(school, 'school');
    const front = school.manifest.networks[0].front_man;
    CutEngine.checkBrief(doc?.request);
    const approved = brief(doc.request);
    const grants = new Map();
    // Bind permissions to this turn's exact site object, published address and
    // revision. A change requires a fresh turn, even during model inference.
    for (const id of ids) {
      if (!Object.hasOwn(sites, id) || !sites[id]) continue;
      try {
        const site = validateSite(sites[id], id);
        grants.set(id, {
          site, address: CutEngine.resolve(school, id).href, version: JSON.stringify(site)
        });
      } catch { /* A bad peer must not remove the other workshop's availability. */ }
    }
    function current(id) {
      const grant = grants.get(id);
      if (!grant || !Object.hasOwn(sites, id) || sites[id] !== grant.site) return null;
      try {
        if (grant.address === CutEngine.resolve(school, id).href &&
            grant.version === JSON.stringify(sites[id])) return grant.site;
      } catch { /* Treat an invalidated binding as a withdrawal. */ }
      return null;
    }
    const available = () => Object.fromEntries(ids.map(id => [id, current(id)]).filter(([, site]) => site));
    const active = () => doc.request && same(doc.request, approved) &&
      approved.material === doc.request.material && approved.thickness === doc.request.thickness;
    const allowed = (id, args) => active() && fields(args, dims) && same(args, approved) && current(id);

    function action(description, parameters, handler) {
      return {
        description, parameters, effect: 'read',
        execute(args = {}, signal) {
          if (signal?.aborted || !active()) return blocked('The request changed or was cancelled.');
          if (!fields(args, parameters.required || [])) return blocked('Use only the declared fields.');
          try { return handler(args); } catch { return blocked(stale); }
        }
      };
    }

    // Recalculation can update the evidence for this one turn only. It never
    // modifies the user's actual plan or accepts a revision on their behalf.
    let evidence = doc;
    function check(recalculate) {
      const shops = available();
      if (!Object.keys(shops).length) return blocked(permission);
      const plan = recalculate ? CutEngine.plan(school, shops, approved) : evidence;
      if (plan.offers?.length !== Object.keys(shops).length) return blocked(stale);
      const result = report(plan, shops, plan === doc ? 'current plan' : 'recomputed for this question');
      evidence = plan;
      return result;
    }
    const actions = {
      website_read_request: action('Read the classroom request and workshop permissions. No workshop is contacted.',
        empty, () => {
          const shops = available();
          return { ok: true, request: { ...approved }, units: 'mm', simulation: true, workshopAccess: 'local data only',
            approvedWorkshops: Object.keys(shops), excluded: ids.filter(id => !shops[id]) };
        }),
      website_find_panels: action('Run a fresh comparison of approved workshops locally. Return checked counts and any separate smaller proposal.',
        empty, () => check(true)),
      website_read_plan: action('Verify the displayed plan and read original versus selected panel counts and cuts for each workshop.',
        empty, () => check(false)),
      website_try_size: action('Compare a hypothetical new panel size and quantity with the current brief. No changes are applied.',
        dimensions, args => {
          const shops = available();
          if (!Object.keys(shops).length) return blocked(permission);
          const candidate = { ...approved, ...args };
          try { CutEngine.checkBrief(candidate); } catch { return blocked('Use whole millimetres from 50 to 1200 and counts from 1 to 60.'); }
          const original = CutEngine.plan(school, shops, approved, { findAlt: false });
          const { total, missing } = CutEngine.recheck(original, shops);
          const trial = CutEngine.plan(school, shops, candidate, { findAlt: false });
          return { ...report(trial, shops, 'hypothetical'), applied: false,
            current: { request: { ...approved }, total, missing } };
        })
    };

    const peers = {};
    for (const id of ids) {
      peers[id] = (args, signal) => {
        const site = !signal?.aborted && allowed(id, args);
        if (!site) return null;
        const front = id + '_planner';
        CutModel.validate(site.network, front);
        return {
          front, network: site.network,
          actions: {
            website_offer: action('Check this workshop for the approved dimensions and quantity. Return verified capacities and cut counts.',
              dimensions, (input) => {
                if (signal?.aborted || !allowed(id, input)) return blocked('The workshop or request is outside the approved scope.');
                const offer = CutEngine.offer(site, id, approved);
                const checked = CutMath.allocate([offer], approved);
                return { ok: true, kind: 'single workshop only', simulation: true,
                  request: { ...approved }, workshop: describe(offer, checked.allocations[0]),
                  total: checked.total, baseline: checked.baseline, missing: checked.missing };
              })
          }
        };
      };
    }
    return { network: school.network, front, actions, peers };
  }
  globalThis.CutActions = Object.freeze({ create });
})();
