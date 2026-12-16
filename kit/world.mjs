// Client for the world's MCP server (the client's systems), with retry on transient errors (503, timeouts).
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

export class WorldError extends Error {
  constructor(tool, message, transient) { super(`${tool}: ${message}`); this.tool = tool; this.transient = transient; }
}
// A 5xx status must stand alone: "\b5\d\d" without a closing \b also matched record ids such as R-5001, so
// "order R-5001 not found" was retried for 45 s (practice-2, 2026-12-15). "not found" is never transient.
const TRANSIENT_RE = /\b(5\d\d|429)\b|unavailable|timeout|timed out|ECONNRESET|ECONNREFUSED|EAI_AGAIN|rate limit|temporar/i;
const TRANSIENT = { test: s => !/not found|unknown|invalid/i.test(s) && TRANSIENT_RE.test(s) };

export function parseResult(tool, r) {
  if (r?.structuredContent !== undefined && r.structuredContent !== null) {
    const s = JSON.stringify(r.structuredContent);
    if (r.isError) throw new WorldError(tool, s, TRANSIENT.test(s));
    return r.structuredContent;
  }
  const text = (r?.content || []).filter(c => c.type === 'text').map(c => c.text).join('\n');
  if (r?.isError) throw new WorldError(tool, text, TRANSIENT.test(text));
  try { return JSON.parse(text); } catch { return { text }; }
}

export function createWorld({ url, token, log = () => {}, maxWaitMs = 45000 }) {
  let client = null;
  async function connect() {
    if (client) return client;
    const c = new Client({ name: 'tenx-app', version: '1' });
    const t = new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers: { Authorization: `Bearer ${token}` } } });
    await c.connect(t);
    client = c;
    return c;
  }
  // maxAttempts caps the tries of this one call (ctx.effect's `attempts` option); the error says how many were made.
  async function call(tool, args = {}, { retry = true, maxAttempts = Infinity } = {}) {
    const start = Date.now();
    let delay = 500;
    for (let i = 0; ; i++) {
      try {
        const c = await connect();
        const r = await c.callTool({ name: tool, arguments: args });
        return parseResult(tool, r);
      } catch (e) {
        const isWorld = e instanceof WorldError;
        const transient = isWorld ? e.transient : true; // transport failures are retried
        if (!isWorld) client = null;
        log('world.error', { tool, attempt: i + 1, transient, error: String(e?.message || e).slice(0, 300) });
        if (!retry || !transient || i + 1 >= maxAttempts || Date.now() - start + delay > maxWaitMs) {
          const err = isWorld ? e : new WorldError(tool, String(e?.message || e), transient);
          err.attempts = i + 1;
          throw err;
        }
        await new Promise(r => setTimeout(r, delay));
        delay = Math.min(delay * 2, 8000);
      }
    }
  }
  async function listTools() { const c = await connect(); return (await c.listTools()).tools; }
  return { call, listTools };
}
