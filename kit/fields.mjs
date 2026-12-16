// Tolerant reading of world records. Before the app goes live nobody has seen a real record (the practice copy
// holds no orders), so specs, fixtures and the app name fields from the tool descriptions: "delivery date",
// "already refunded". The live world may call them delivered_on and refunded (practice-11, 2026-12-16: every
// routine ticket was handed to a person because order.delivery_date was undefined).
// tolerant(record) answers a read of a field the record lacks from the one field whose name means the same:
// the same word stems once filler words (on, at, date, amount, already, ...) are dropped. Fields the record has
// are untouched, keys and JSON output are unchanged, and an unclear match answers undefined as before.
const FILLER = new Set(['on', 'at', 'date', 'day', 'time', 'ts', 'amount', 'amt', 'value', 'already', 'total', 'sum',
  'cents', 'cent', 'usd', 'dollars', 'is', 'has', 'was', 'the', 'of', 'in', 'iso', 'num', 'number', 'no', 'count']);
const ESSENTIAL = new Set(['number', 'id']);

function stem(w) {
  return w.length > 4 ? w.replace(/ies$/, 'y').replace(/(ing|ed|es|s|y)$/, '') : w;
}
export function fieldKey(name) {
  const words = String(name).replace(/([a-z])([A-Z])/g, '$1_$2').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  const kept = words.filter(w => !FILLER.has(w) || ESSENTIAL.has(w) && words.length === 1);
  return (kept.length ? kept : words).map(stem).sort().join('+');
}

const PROXIED = new WeakSet();
export function tolerant(value) {
  if (!value || typeof value !== 'object' || PROXIED.has(value)) return value;
  const p = new Proxy(value, {
    get(t, k, r) {
      if (typeof k !== 'string' || k in t) return tolerant(Reflect.get(t, k, r));
      if (Array.isArray(t)) return undefined;
      const want = fieldKey(k);
      const hits = Object.keys(t).filter(x => fieldKey(x) === want);
      return hits.length === 1 ? tolerant(t[hits[0]]) : undefined;
    },
    has(t, k) {
      if (k in t || typeof k !== 'string' || Array.isArray(t)) return k in t;
      const want = fieldKey(k);
      return Object.keys(t).filter(x => fieldKey(x) === want).length === 1;
    },
  });
  PROXIED.add(p);
  return p;
}
