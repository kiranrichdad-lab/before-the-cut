/* Before the Cut • browser execution of a constrained Neuro SAN graph.
 * Caller supplies a consent-aware, read-only action registry. No peer can
 * install a handler, choose a router or see credentials or chat history.
 */
(() => {
  'use strict';

  const limits = Object.freeze({ requests: 8, tools: 12, timeoutMs: 90_000, tokens: 640 });
  const peers = ['mill', 'studio'];
  const roles = {
    coordinator: ['website_read_request', 'website_find_panels', 'website_read_plan', 'verifier', ...peers],
    verifier: ['website_read_plan', 'website_try_size'],
    mill_planner: ['website_offer'],
    studio_planner: ['website_offer']
  };
  const object = v => v !== null && typeof v === 'object' && !Array.isArray(v);
  const string = (v, n) => typeof v === 'string' && v.trim() && v.length <= n;
  const between = (v, a, b) => Number.isSafeInteger(v) && v >= a && v <= b;
  class Failure extends Error {}
  function requireThat(condition, message = 'Unsupported or invalid agent network.') {
    if (!condition) throw new Failure(message);
  }

  // Addresses are declarations. Only the caller's own loader resolves them.
  function toolName(ref) {
    requireThat(string(ref, 1024));
    if (!ref.includes('/')) return ref;
    const name = peers.find(id => ref.endsWith('/peers/' + id + '/' + id));
    requireThat(name);
    let url;
    try { url = new URL(ref); } catch { throw new Failure('Invalid workshop reference.'); }
    const local = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
    requireThat(!url.username && !url.password && !url.search && !url.hash &&
      (url.protocol === 'https:' || (url.protocol === 'http:' && local)));
    return name;
  }

  function validate(network, front) {
    requireThat(object(network) && Array.isArray(network.tools) && between(network.tools.length, 2, 10));
    const networkName = network.metadata?.name;
    requireThat((front === 'coordinator' && networkName === 'school') ||
      (peers.includes(networkName) && front === networkName + '_planner'));
    requireThat(network.metadata.front_man === front && between(network.max_steps, 1, 8));
    const entries = new Map();
    for (const tool of network.tools) {
      requireThat(object(tool) && string(tool.name, 64) && !entries.has(tool.name));
      requireThat(!('class' in tool) && !('args' in tool) && !('allow' in tool));
      entries.set(tool.name, tool);
    }
    const reached = new Set();
    function visit(name) {
      if (reached.has(name)) return;
      reached.add(name);
      const tool = entries.get(name);
      requireThat(tool);
      if (name.startsWith('website_')) {
        requireThat(tool.toolbox === name && !tool.tools && !tool.instructions);
        return;
      }
      requireThat(Object.hasOwn(roles, name) && !tool.toolbox && string(tool.instructions, 4096));
      requireThat(string(tool.function?.description, 600) &&
        tool.function?.parameters?.properties?.request?.type === 'string');
      requireThat(Array.isArray(tool.tools) && tool.tools.length > 0);
      const seen = new Set();
      for (const ref of tool.tools) {
        const id = toolName(ref);
        requireThat(roles[name].includes(id) && !seen.has(id));
        seen.add(id);
        if (!peers.includes(id)) visit(id);
      }
    }
    visit(front);
    requireThat(entries.size === reached.size);
    return true;
  }

  const routers = ['https://api.openai.com/v1', 'https://openrouter.ai/api/v1', 'https://api.otari.ai/api/v1', 'https://eu.api.otari.ai/api/v1'];
  const localRouter = globalThis.location?.origin === 'http://127.0.0.1:8787' &&
    globalThis.location?.protocol === 'http:' ? 'http://127.0.0.1:8787/v1' : null;
  if (localRouter) routers.push(localRouter);
  function validateConfig(config) {
    requireThat(object(config) && typeof config.url === 'string', 'Choose a supported model router.');
    const router = config.url.replace(/\/$/, '');
    requireThat(routers.includes(router), 'Choose a supported model router.');
    if (router === localRouter) {
      requireThat(config.key === '', 'Local inference does not accept credentials.');
    } else {
      requireThat(string(config.key, 2048) && /^[!-~]+$/.test(config.key),
        'Enter the provider key in model settings.');
      requireThat(!config.url.includes(config.key), 'Choose a supported HTTPS model router.');
    }
    requireThat(string(config.model, 160) && /^[A-Za-z0-9_.:/-]+$/.test(config.model) &&
      (!config.key || !config.model.includes(config.key)), 'Enter a valid model ID.');
    return true;
  }

  const integer = (minimum, maximum) => ({ type: 'integer', minimum, maximum });
  const dimensions = {
    type: 'object', additionalProperties: false, required: ['w', 'h', 'qty'],
    properties: { w: integer(50, 1200), h: integer(50, 1200), qty: integer(1, 60) }
  };
  const empty = { type: 'object', properties: {}, additionalProperties: false };
  function validArgs(id, args) {
    if (!object(args)) return false;
    const n = Object.keys(args).length;
    if (id === 'verifier') return n === 1 && string(args.request, 2048);
    if (peers.includes(id) || id === 'website_try_size' || id === 'website_offer') {
      return n === 3 && ['w', 'h', 'qty'].every(k => Object.hasOwn(args, k)) &&
        between(args.w, 50, 1200) && between(args.h, 50, 1200) && between(args.qty, 1, 60);
    }
    return n === 0;
  }

  const malformed = 'The router returned an incomplete or unsupported reply.';
  // Parse UTF-8 SSE incrementally. Never run a partial tool argument or show
  // untrusted model text until the complete choice has passed validation.
  async function readChoice(response) {
    const stream = response.headers.get('content-type')?.toLowerCase().includes('text/event-stream');
    const reader = response.body?.getReader();
    requireThat(reader, malformed);
    const utf8 = new TextDecoder('utf-8', { fatal: true });
    let bytes = 0, buffer = '', content = '', end = null, done = false;
    const calls = [];
    function ingest(data) {
      if (data === '[DONE]') { done = true; return; }
      const packet = JSON.parse(data);
      requireThat(object(packet) && !packet.error && Array.isArray(packet.choices) && packet.choices.length <= 1, malformed);
      if (!packet.choices.length) return; // Terminal usage report.
      const choice = packet.choices[0];
      requireThat(object(choice) && (choice.index ?? 0) === 0 && !end, malformed);
      // Some compatible routers omit the empty terminal delta.
      const delta = choice.delta ?? choice.message ?? (choice.finish_reason ? {} : null);
      requireThat(object(delta) && !delta.refusal && !delta.function_call, malformed);
      if (delta.content != null) {
        requireThat(typeof delta.content === 'string', malformed);
        content += delta.content;
        requireThat(content.length <= 8192, malformed);
      }
      if (delta.tool_calls != null) {
        requireThat(Array.isArray(delta.tool_calls), malformed);
        delta.tool_calls.forEach((part, ordinal) => {
          requireThat(object(part) && (part.function == null || object(part.function)), malformed);
          const index = part.index ?? ordinal;
          requireThat(between(index, 0, 5) && (!part.type || part.type === 'function'), malformed);
          const call = calls[index] ??= { id: '', type: 'function', function: { name: '', arguments: '' } };
          if (part.id != null && part.id !== '') {
            requireThat(string(part.id, 200) && (!call.id || call.id === part.id), malformed);
            call.id = part.id;
          }
          for (const key of ['name', 'arguments']) {
            const text = part.function?.[key] ?? '';
            requireThat(typeof text === 'string', malformed);
            // Accept repeated name headers, but never coalesce argument tokens.
            if (key !== 'name' || call.function.name !== text) call.function[key] += text;
            requireThat(call.function[key].length <= (key === 'name' ? 64 : 4096), malformed);
          }
        });
      }
      end = choice.finish_reason;
    }
    function event(block) {
      const fields = block.split(/\r?\n/).filter(line => line.startsWith('data:'));
      const data = fields.map(line => line.slice(5).trimStart()).join('\n').trim();
      if (data) ingest(data);
    }
    try {
      while (!done) {
        const part = await reader.read();
        if (part.done) break;
        bytes += part.value.byteLength;
        requireThat(bytes <= 131072, 'Router response exceeded the size limit.');
        buffer += utf8.decode(part.value, { stream: true });
        if (stream) {
          const blocks = buffer.split(/\r?\n\r?\n/);
          buffer = blocks.pop();
          for (const block of blocks) { event(block); if (done) break; }
        }
      }
      if (!done) {
        buffer += utf8.decode();
        if (stream) event(buffer);
        else ingest(buffer);
      }
    } finally {
      reader.cancel().catch(() => {});
    }
    const ids = new Set();
    for (const call of calls) {
      requireThat(call && string(call.id, 200) && !ids.has(call.id) &&
        string(call.function.name, 64) && string(call.function.arguments, 4096), malformed);
      ids.add(call.id);
    }
    // Compatible servers can terminate a complete function call with "stop".
    // A missing reason, length limit or content filter always fails closed.
    requireThat(calls.length ? end === 'tool_calls' || end === 'stop' : end === 'stop' && content.trim(), malformed);
    return calls.length ? { role: 'assistant', content: content || null, tool_calls: calls }
      : { role: 'assistant', content };
  }

  function definition(id, registry, agents) {
    if (peers.includes(id)) {
      return { name: id, description: 'Consult ' + (id === 'mill' ? 'North Mill' : 'East Studio') +
        ' about the current approved panel dimensions and quantity.', parameters: dimensions };
    }
    if (id === 'verifier') {
      const agent = agents.get(id);
      return { name: id, description: agent.function.description, parameters: agent.function.parameters };
    }
    const action = Object.hasOwn(registry, id) && registry[id];
    requireThat(typeof action?.execute === 'function' && action.effect === 'read' && string(action.description, 1024),
      'A declared action is unavailable. Reload the page.');
    const fallback = id === 'website_try_size' || id === 'website_offer' ? dimensions : empty;
    return { name: id, description: action.description, parameters: action.parameters ?? fallback };
  }

  const sameSize = (a, b) => ['w', 'h', 'qty'].every(k => a?.[k] === b[k]);
  // Emit only selected numerical evidence from the local offer action. Text
  // generated by either model is never a source of verified measurements.
  function checkedOffer(id, size, offer) {
    if (offer?.ok !== true || offer.workshop?.id !== id || !sameSize(offer.request, size) ||
        !between(offer.workshop.revision, 1, Number.MAX_SAFE_INTEGER) ||
        !between(offer.total, 0, size.qty) || !between(offer.baseline, 0, offer.total) ||
        offer.missing !== size.qty - offer.total || offer.workshop.assigned !== offer.total) return null;
    const { total, baseline, missing } = offer;
    return { id, revision: offer.workshop.revision, ...size, total, baseline, missing };
  }

  async function run({ network, front, request, config, actions, peers: loaders = {}, onEvent, signal, consult }) {
    validateConfig(config);
    validate(network, front);
    requireThat(string(request, 4096), 'Enter a shorter question, up to 4,096 characters.');
    const directed = consult !== undefined;
    requireThat(!directed || (front === 'coordinator' && peers.includes(consult)),
      'Select one published workshop for a direct consultation.');
    const { key, model } = config;
    const router = config.url.replace(/\/$/, '');
    const controller = new AbortController();
    const abort = () => controller.abort();
    signal?.addEventListener('abort', abort, { once: true });
    if (signal?.aborted) abort();
    const timeout = setTimeout(abort, limits.timeoutMs);
    const budget = 'This question reached its model or tool limit. Try a narrower question.';
    const refused = 'No checked offer for the selected workshop. Check its approval and current request.';
    const wrongCall = 'The model did not call the requested tool with the exact approved dimensions.';
    let requests = 0, tools = 0;
    const consulted = new Set();
    // A model may prioritize one aspect of a shop's offer. It has no authority
    // to book a job or state a capacity. All measurements come from the tool.
    let directOffer;
    function explain(answer, offer, agent) {
      const tag=answer.trim().toUpperCase();
      const {total,baseline,missing,workshop:w,request:q}=offer;
      const shop=w.id==='mill'?'North Mill':'East Studio';
      const count=total+' of '+q.qty+' panels fit at '+shop+' alone.';
      const facts={
        COVERAGE: count+' '+(missing?missing+' still needed. Check another workshop.':'The whole request fits in this layout.'),
        LAYOUT: shop+' can fit '+baseline+' in the original layout and '+total+' in the proposed layout.'+(missing?' The class still needs '+missing+'.':''),
        CUTS: count+' The proposed layout uses '+w.cuts+' of '+w.cutLimit+' allowed cuts with a '+w.kerfMm+' mm blade.'+(missing?' Shortfall: '+missing+'.':'')
      };
      const matched=Object.hasOwn(facts,tag);
      event('focus',agent,matched?'ok':'blocked',matched?tag:'No supported focus');
      return (matched?facts[tag]:'Model suggestion withheld. '+facts.COVERAGE)+' Simulation only. No stock reserved.';
    }

    function safe(value) {
      requireThat(typeof value === 'string' && (!key || !value.includes(key)),
        'Possible credential in data. Clear this question and check your settings.');
      return value;
    }
    function event(type, agent, status, tool, evidence) {
      if (!controller.signal.aborted) onEvent?.({ type, agent, status, ...(tool ? { tool } : {}),
        ...(evidence ? { evidence } : {}) });
    }
    async function complete(agent, messages, definitions, force) {
      controller.signal.throwIfAborted();
      requireThat(++requests <= limits.requests, budget);
      const cap = router === routers[0] ? 'max_completion_tokens' : 'max_tokens';
      const body = safe(JSON.stringify({ model, stream: true, [cap]: directed && router===localRouter ? 110 : limits.tokens, messages,
        ...(definitions.length ? { tools: definitions } : {}),
        ...(force ? { tool_choice: { type: 'function', function: { name: force } }, parallel_tool_calls: false } : {}) }));
      requireThat(body.length <= 48000, 'This question has too much evidence for one turn.');
      event('model', agent, 'start');
      try {
        const response = await fetch(router + '/chat/completions', {
          method: 'POST', credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer',
          cache: 'no-store', mode: 'cors', signal: controller.signal,
          headers: { 'Content-Type': 'application/json',
            ...(router === localRouter ? {} : { Authorization: 'Bearer ' + key }) }, body
        });
        requireThat(response.ok && !response.redirected, 'Model request failed (HTTP ' + response.status +
          '). Check your key, endpoint and model, or use local mode.');
        const choice = await readChoice(response);
        safe(JSON.stringify(choice));
        event('model', agent, 'ok');
        return choice;
      } catch (error) {
        event('model', agent, 'error');
        throw error;
      }
    }

    async function ask(graph, agent, question, registry, scope) {
      controller.signal.throwIfAborted();
      const agents = new Map(graph.tools.map(t => [t.name, t]));
      const current = agents.get(agent);
      const allowed = current.tools.map(toolName);
      const target = directed ? (scope ? 'website_offer' : consult) : null;
      let approved = scope;
      if (target) requireThat(allowed.includes(target) && graph.max_steps >= 2, refused);
      if (target && !scope) {
        // A direct request is an explicit UI choice, never inferred from chat.
        // Read the approved brief before disclosing anything to the router.
        const read = 'website_read_request';
        requireThat(allowed.includes(read) && Object.hasOwn(loaders, consult) &&
          typeof loaders[consult] === 'function', refused);
        definition(read, registry, agents);
        tools++;
        event('tool', agent, 'start', read);
        const brief = await registry[read].execute({}, controller.signal);
        const { w, h, qty } = brief?.request ?? {};
        approved = { w, h, qty };
        const permitted = brief?.ok === true && validArgs(consult, approved) &&
          Array.isArray(brief.approvedWorkshops) && brief.approvedWorkshops.includes(consult);
        event('tool', agent, permitted ? 'ok' : 'blocked', read);
        requireThat(permitted, refused);
        question += '\nThe current request was read locally. Ask only ' + consult +
          ' with these exact arguments: ' + JSON.stringify(approved);
      }
      const definitions = (target ? [target] : allowed).map(id => {
        const fn = definition(id, registry, agents);
        // Single-value schemas help small models, but are never trusted for authorization.
        if (target) fn.parameters = { ...dimensions, properties: Object.fromEntries(
          dimensions.required.map(k => [k, { type: 'integer', enum: [approved[k]] }])) };
        return { type: 'function', function: fn };
      });
      const messages = [
        { role: 'system', content: current.instructions },
        { role: 'user', content: safe(question) }
      ];
      let evidence;
      async function dispatch(id, args) {
        if (!validArgs(id, args)) return { ok: false, reason: 'Use the declared fields and supported dimensions.' };
        // A specialist needs one tool round and one answer. Reserve another
        // request for the coordinator so expensive hand-offs can fail softly.
        if ((peers.includes(id) || id === 'verifier') &&
            (requests + 3 > limits.requests || tools >= limits.tools)) {
          return { ok: false, reason: 'Insufficient budget for another consultation. Use checked evidence only.' };
        }
        if (id === 'verifier') {
          const answer = await ask(graph, id, args.request, registry);
          if (!answer.evidence) return { ok: false, reason: 'The reviewer did not obtain checked evidence.' };
          return { review: answer.text, evidence: answer.evidence };
        }
        if (peers.includes(id)) {
          if (consulted.has(id)) return { ok: false, reason: 'Workshop already consulted this turn.' };
          const load = Object.hasOwn(loaders, id) && loaders[id];
          const peer = typeof load === 'function' ? await load(args, controller.signal) : null;
          if (!peer) return { ok: false, reason: 'Workshop unavailable or permission not granted.' };
          requireThat(peer.front === id + '_planner', 'Workshop identity mismatch.');
          validate(peer.network, peer.front);
          consulted.add(id);
          // Never include the parent's transcript, metadata or credentials.
          const answer = await ask(peer.network, peer.front, JSON.stringify(args), peer.actions, args);
          if (!answer.evidence) return { ok: false, reason: 'No checked offer was returned.' };
          return { explanation: answer.text, offer: answer.evidence };
        }
        if (scope && !sameSize(args, scope)) {
          return { ok: false, reason: 'Only the approved dimensions can be evaluated.' };
        }
        const result = await registry[id].execute(args, controller.signal);
        if (result != null && result.ok !== false) evidence = result;
        return result ?? { ok: false, reason: 'No evidence available.' };
      }

      for (let step = 0; step < graph.max_steps; step++) {
        const reserve = agent === front ? 0 : 1;
        const finalStep = (directed && step > 0) || step + 1 === graph.max_steps ||
          requests + 1 + reserve >= limits.requests || tools >= limits.tools;
        const force = step === 0 ? target : null;
        requireThat(!force || !finalStep, budget);
        const answer = await complete(agent, messages, finalStep ? [] : definitions, force);
        if (force) requireThat(answer.tool_calls?.length === 1 && answer.tool_calls[0].function.name === force, wrongCall);
        if (!answer.tool_calls) {
          if (directed) {
            const checked=scope?evidence:directOffer;
            requireThat(checked,refused);
            return {text:explain(answer.content,checked,agent),evidence};
          }
          // This is a planning tool. Reject common operational overclaims in
          // ordinary free text too. Advisory prose is never used for export.
          const unsafe=/\b(?:ready to (?:proceed|start|ship|cut|fulfi[l]+)|(?:have|has|is|are|was|were|successfully) (?:been )?(?:booked|reserved|ordered|confirmed|allocated stock)|guaranteed (?:delivery|stock|supply)|(?:order|reservation|booking) (?:is )?(?:placed|accepted|confirmed))\b/i;
          return { text: unsafe.test(answer.content)?'Model suggestion withheld. This simulation cannot confirm inventory or place an order. Review the checked layout.':answer.content, evidence };
        }
        requireThat(!finalStep, budget);
        messages.push(answer);
        // Validate the complete set before dispatching any part of the batch.
        const calls = answer.tool_calls.map(call => {
          const id = call.function.name;
          requireThat(allowed.includes(id), 'The model requested a tool outside this agent’s policy.');
          const raw = safe(call.function.arguments);
          let args;
          try { args = JSON.parse(raw); } catch { throw new Failure(force ? wrongCall : malformed); }
          // Exact numeric objects have three separators. Reject duplicate JSON
          // keys rather than accepting the parser's last value for a dimension.
          if (force) requireThat(validArgs(id, args) && sameSize(args, approved) &&
            raw.split(':').length === 4, wrongCall);
          return { id, callId: call.id, args };
        });
        requireThat(tools + calls.length <= limits.tools, budget);
        tools += calls.length;
        for (const { id, callId, args } of calls) {
          controller.signal.throwIfAborted();
          const type = id.startsWith('website_') ? 'tool' : 'delegate';
          event(type, agent, 'start', id);
          try {
            const result = await dispatch(id, args);
            const content = safe(JSON.stringify(result));
            requireThat(content.length <= 12000, 'The tool result is too large to send to the model.');
            const summary = peers.includes(id) ? checkedOffer(id, args, result.offer) : null;
            if (force) requireThat(scope ? checkedOffer(consult, scope, result) : summary, refused);
            messages.push({ role: 'tool', tool_call_id: callId, content });
            if(force) {
              if(!scope) directOffer=result.offer;
              messages.push({role:'user',content:'For the checked simulation, select the most useful next explanation. Reply with exactly one word: COVERAGE for a shortfall, LAYOUT for changed capacity, or CUTS for cutting effort. Do not write any other text.'});
            }
            event(type, agent, result.ok === false ? 'blocked' : 'ok', id, summary);
          } catch (error) {
            event(type, agent, 'error', id);
            throw error;
          }
        }
      }
      throw new Failure(budget);
    }

    try {
      // Bound handlers as well as fetch, even if a handler ignores its signal.
      const stopped = new Promise((_, reject) => {
        controller.signal.addEventListener('abort', () => reject(new Failure('Request cancelled.')), { once: true });
      });
      const result = await Promise.race([ask(network, front, request, actions), stopped]);
      return safe(result.text);
    } catch (error) {
      if (controller.signal.aborted) throw new Failure('Model request stopped or timed out. Local mode is available.');
      if (error instanceof Failure) throw error;
      // Never forward arbitrary provider/handler errors to logs or the page.
      throw new Failure('Model or tool unavailable. Check the connection and model settings, or use local mode.');
    } finally {
      clearTimeout(timeout);
      signal?.removeEventListener('abort', abort);
      abort();
    }
  }

  globalThis.CutModel = Object.freeze({ run, validate, validateConfig, limits, localRouter, routers: Object.freeze(routers) });
})();
