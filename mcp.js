/* A read-only MCP adapter. Browser and stdio share the same JSON boundary.
 * No file access, model, network, client-supplied code or machine control. */
(() => {
  'use strict';
  const current = '2026-07-28', legacy = '2025-11-25', maxBytes = 65536;
  const ns = 'io.modelcontextprotocol/';
  const info = { name: 'before-the-cut-verifier', version: '1.0.0' };
  const capabilities = { tools: { listChanged: false } };
  const object = v => v !== null && typeof v === 'object' && !Array.isArray(v);
  const record = properties => ({
    type: 'object', properties, required: Object.keys(properties), additionalProperties: false
  });
  const integer = (minimum, maximum) => ({ type: 'integer', minimum, maximum });
  const list = (items, maxItems, minItems = 0) => ({ type: 'array', items, minItems, maxItems });
  const text = maxLength => ({ type: 'string', maxLength });
  const bool = { type: 'boolean' };
  const coordinate = integer(0, 2400), length = integer(1, 2400);
  const rectangle = record({ x: coordinate, y: coordinate, w: length, h: length });
  const cut = record({ ...rectangle.properties, axis: { enum: ['x', 'y'] } });
  const version = integer(1, Number.MAX_SAFE_INTEGER), kerf = integer(1, 8);
  const material = { material: text(64), thickness: integer(1, 100) };
  const stock = record({
    id: text(64), version, w: integer(250, 2400), h: integer(250, 2400),
    jobW: integer(50, 2400), jobH: integer(50, 2400), kerf, rotate: bool, ...material
  });
  const request = record({ w: integer(50, 1200), h: integer(50, 1200), qty: integer(1, 60), ...material });
  const plan = record({
    id: { enum: ['original', 'rotated'] }, stockId: text(64), version, binding: text(1024), rotated: bool,
    kerf, jobs: list(rectangle, 2, 2), strip: { anyOf: [rectangle, { type: 'null' }] },
    spares: list(rectangle, 2), panels: list(rectangle, 60), capacity: integer(0, 60),
    cuts: integer(1, 123), sequence: list(cut, 123, 1), jobCuts: integer(1, 3),
    endCuts: list(integer(1, 123), 60)
  });
  const tool = {
    name: 'check_layout', title: 'Replay one panel layout',
    description: 'Verify one Before the Cut layout against supplied stock and request. Read ok and errors. This does not verify inventory, pricing or machine safety.',
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    inputSchema: record({ stock, request, plan }),
    outputSchema: record({ ok: bool, errors: list(text(512), 4) })
  };

  // Only the fixed schema vocabulary above is interpreted, never caller schemas.
  function matches(schema, value) {
    if (schema.enum) return schema.enum.includes(value);
    if (schema.anyOf) return schema.anyOf.some(s => matches(s, value));
    switch (schema.type) {
      case 'object': return object(value) && Object.keys(value).length === schema.required.length &&
        schema.required.every(k => Object.hasOwn(value, k) && matches(schema.properties[k], value[k]));
      case 'array': return Array.isArray(value) && value.length >= schema.minItems &&
        value.length <= schema.maxItems && value.every(v => matches(schema.items, v));
      case 'integer': return Number.isSafeInteger(value) && value >= schema.minimum && value <= schema.maximum;
      case 'string': return typeof value === 'string' && value.length <= schema.maxLength;
      case 'boolean': return typeof value === 'boolean';
      case 'null': return value === null;
      default: return false;
    }
  }
  const failure = message => ({ ok: false, errors: [message] });
  function check(args) {
    const isError = !matches(tool.inputSchema, args);
    const result = isError ? failure('Expected exactly stock, request and one complete plan within the listed schema limits.')
      : CutMath.verify(args.stock, args.request, args.plan);
    return { isError, structuredContent: result, content: [{ type: 'text', text: JSON.stringify(result) }] };
  }
  const error = (id, code, message, data) => ({ jsonrpc: '2.0', id, error: { code, message, data } });
  const invalid = id => error(id, -32602, 'Invalid parameters');
  const oversized = () => JSON.stringify(error(null, -32600, 'Message exceeds 64 KiB'));
  function createServer() {
    let phase = 'new';
    function dispatch(msg) {
      const validId = Number.isSafeInteger(msg?.id) || (typeof msg?.id === 'string' && msg.id.length <= 256);
      if (!object(msg) || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string' ||
          (Object.hasOwn(msg, 'id') && !validId)) return error(null, -32600, 'Invalid request');
      const { method, id, params = {} } = msg;
      if (!validId) {
        if (method === 'notifications/initialized' && phase === 'starting') phase = 'ready';
        return null; // Notifications never receive a response.
      }
      if (!object(params)) return invalid(id);
      const legacyReply = result => ({ jsonrpc: '2.0', id, result });
      if (method === 'initialize') {
        if (phase !== 'new' || typeof params.protocolVersion !== 'string' || !object(params.capabilities) ||
            typeof params.clientInfo?.name !== 'string' || typeof params.clientInfo?.version !== 'string') return invalid(id);
        phase = 'starting';
        return legacyReply({ protocolVersion: legacy, capabilities, serverInfo: info });
      }
      const meta = params._meta;
      const modern = method === 'server/discover' || meta?.[ns + 'protocolVersion'] !== undefined;
      if (modern) {
        const version = meta?.[ns + 'protocolVersion'];
        if (typeof version !== 'string' || !object(meta?.[ns + 'clientCapabilities'])) return invalid(id);
        if (version !== current) return error(id, -32022, 'Unsupported protocol version',
          { supported: [current, legacy], requested: version.slice(0, 32) });
      } else if (phase !== 'ready' && method !== 'ping') return invalid(id);
      const reply = result => legacyReply(modern ?
        { resultType: 'complete', _meta: { [ns + 'serverInfo']: info }, ...result } : result);
      switch (method) {
        case 'server/discover': return reply({ supportedVersions: [current, legacy], capabilities });
        case 'ping': return reply({});
        case 'tools/list': return params.cursor === undefined ? reply({ tools: [tool] }) : invalid(id);
        case 'tools/call':
          if (params.name !== tool.name || (params.arguments !== undefined && !object(params.arguments))) return invalid(id);
          return reply(check(params.arguments));
        default: return error(id, -32601, 'Method not found');
      }
    }
    return line => {
      if (typeof line !== 'string' || line.length > maxBytes || new TextEncoder().encode(line).length > maxBytes) {
        return oversized();
      }
      let message;
      try { message = JSON.parse(line); }
      catch { return JSON.stringify(error(null, -32700, 'Invalid JSON')); }
      try {
        const response = dispatch(message);
        return response ? JSON.stringify(response) : null;
      } catch {
        return JSON.stringify(error(null, -32603, 'Verifier unavailable'));
      }
    };
  }

  // Same request/response bytes as the stdio endpoint. No socket or child
  // process is needed for this browser client. All decisions are synchronous.
  const send = createServer();
  let serial = 0, discovered = false;
  function call(method, params = {}) {
    const id = ++serial;
    const _meta = {
      [ns + 'protocolVersion']: current, [ns + 'clientCapabilities']: {},
      [ns + 'clientInfo']: { name: 'before-the-cut-browser', version: '1.0.0' }
    };
    const response = JSON.parse(send(JSON.stringify({ jsonrpc: '2.0', id, method, params: { ...params, _meta } })));
    if (response?.id !== id || response.result?.resultType !== 'complete') throw Error('Invalid MCP response');
    return response.result;
  }
  function checkLayout(stock, request, plan) {
    try {
      if (!discovered) {
        discovered = call('server/discover').supportedVersions.includes(current) &&
          call('tools/list').tools.some(t => t.name === tool.name && t.annotations.readOnlyHint);
        if (!discovered) return failure('Layout checker unavailable.');
      }
      const result = call('tools/call', { name: tool.name, arguments: { stock, request, plan } }).structuredContent;
      if (matches(tool.outputSchema, result)) return result;
    } catch { /* Fail closed, including when a caller passes non-JSON input. */ }
    return failure('Could not verify the supplied layout.');
  }
  globalThis.CutMCP = Object.freeze({ checkLayout, createServer, maxBytes });
})();
