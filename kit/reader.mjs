// The reader: customer text → a typed JSON object, never an action.
// The text is sent to the harness's model endpoint marked as data; the answer must match the given JSON schema.
// Readings are cached by a hash of (text, schema, instructions), so the same message always reads the same way.
import crypto from 'node:crypto';

export function createReader({ q, productId, version, harnessUrl = process.env.HARNESS_URL, timeoutMs = 30000 }) {
  return async function read({ text, schema, instructions = '', requestId }) {
    const h = crypto.createHash('sha256').update(JSON.stringify([text, schema, instructions])).digest('hex');
    const hit = q.readGet.get(h);
    if (hit) return JSON.parse(hit.v);
    if (!harnessUrl) return null;
    try {
      const r = await fetch(`${harnessUrl}/internal/read`, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ product_id: productId, version, request_id: requestId, text, schema, instructions }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!r.ok) return null;
      const { value } = await r.json();
      if (value != null) q.readSet.run(h, JSON.stringify(value));
      return value ?? null;
    } catch { return null; }
  };
}
