import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import { handle } from '../app/logic.mjs';
import { fakeWorld, runApp } from '../kit/testing.mjs';

const policy = JSON.parse(fs.readFileSync(new URL('../app/policy.json', import.meta.url)));
function world(postFails = 0) {
  let f = 0;
  return fakeWorld({
    helpdesk_get_ticket: () => ({ ticket_id: 'T-9', ticket: { customer_id: 'C-9', order_id: 'O-9', status: 'open' }, text: 'Please refund $10.00 (1000 cents).', replies: [], merged_into: null }),
    helpdesk_search: () => ({ ticket_ids: ['T-9'] }),
    payments_get: () => ({ paid: 5000, refunded: 0, credited: 0, remaining: 5000 }),
    payments_refund: (a) => ({ refund_id: 'RF-9', order_id: a.order_id, amount: a.amount, status: 'accepted' }),
    teamchat_post: () => { if (f++ < postFails) throw Object.assign(new Error('503'), { transient: true }); return { ok: true }; },
  });
}
const tk = { kind: 'ticket.created', virtual_now: '2026-03-12T10:00:00Z', payload: { ticket_id: 'T-9', order_id: 'O-9' } };
const run = (w, d) => runApp({ policy, logic: { handle }, world: w, deliveries: d });
const posts = (w) => w.effects.filter((e) => e.tool === 'teamchat_post');

test('refund is posted once in the channel, even on a re-sent ticket', async () => {
  const w = world();
  await run(w, [tk, tk]);
  assert.equal(posts(w).length, 1);
  assert.match(posts(w)[0].args.text, /O-9/);
  assert.match(posts(w)[0].args.text, /T-9/);
});

test('post failure does not block the customer reply or repeat the refund', async () => {
  const w = world(5);
  await run(w, [tk]);
  assert.equal(w.effects.filter((e) => e.tool === 'payments_refund').length, 1);
  assert.ok(w.effects.some((e) => e.tool === 'helpdesk_reply'));
});
