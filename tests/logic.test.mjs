import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import { handle } from '../app/logic.mjs';
import { fakeWorld, runApp } from '../kit/testing.mjs';

const policy = JSON.parse(fs.readFileSync(new URL('../app/policy.json', import.meta.url)));
function setup({ text = 'Please refund $20.00', paid = 5000, refunded = 0, refundErr = null, customer = 'C-1' } = {}) {
  const world = fakeWorld({
    helpdesk_get_ticket: (a) => ({ ticket_id: a.ticket_id, ticket: { customer_id: 'C-1', order_id: 'O-1' }, text, replies: [], merged_into: null }),
    helpdesk_search: () => ({ ticket_ids: ['T-1'] }),
    payments_get: () => ({ order_id: 'O-1', customer_id: customer, paid, refunded, credited: 0, remaining: paid - refunded }),
    payments_refund: () => { if (refundErr) throw new Error(refundErr); return { refund_id: 'RF-1', ok: true }; },
  });
  return { world, reader: async () => ({ asks_refund: true, full_refund: false, amount: null, currency: null, conflicting: false, order_id: null }) };
}
const run = (s, deliveries) => runApp({ policy, logic: { handle }, world: s.world, reader: s.reader, deliveries });
const tk = (id = 'r1') => ({ request_id: id, kind: 'ticket.created', virtual_now: '2026-12-16T10:00:00Z', payload: { ticket_id: 'T-1', order_id: 'O-1' } });
const of = (w, tool) => w.effects.filter((e) => e.tool === tool);

test('refunds the requested amount once, even when the ticket is re-sent', async () => {
  const s = setup();
  await run(s, [tk('a'), tk('b')]);
  assert.equal(of(s.world, 'payments_refund').length, 1);
  assert.equal(of(s.world, 'payments_refund')[0].args.amount, 2000);
  assert.equal(of(s.world, 'helpdesk_reply').length, 1);
});

test('caps at what is left and explains it', async () => {
  const s = setup({ text: 'Refund $50.00 please', paid: 5000, refunded: 3000 });
  await run(s, [tk()]);
  assert.equal(of(s.world, 'payments_refund')[0].args.amount, 2000);
  assert.match(of(s.world, 'helpdesk_reply')[0].args.text, /limited/);
});

test('full refund uses the paid amount; nothing left means no refund', async () => {
  const a = setup({ text: 'I want a full refund' });
  await run(a, [tk()]);
  assert.equal(of(a.world, 'payments_refund')[0].args.amount, 5000);
  const b = setup({ text: 'Refund $10.00', refunded: 5000 });
  await run(b, [tk()]);
  assert.equal(of(b.world, 'payments_refund').length, 0);
});

test('unclear amount asks; foreign customer goes to staff untouched', async () => {
  const a = setup({ text: 'please refund me' });
  await run(a, [tk()]);
  assert.equal(of(a.world, 'payments_refund').length, 0);
  assert.equal(of(a.world, 'helpdesk_set_status')[0].args.status, 'pending');
  const b = setup({ customer: 'C-9' });
  await run(b, [tk()]);
  assert.equal(of(b.world, 'payments_refund').length, 0);
});

test('uncertain refund is not retried and not repeated on re-send', async () => {
  const s = setup({ refundErr: 'timeout' });
  await run(s, [tk('a'), tk('b')]);
  assert.ok(of(s.world, 'payments_refund').length <= 1);
});

test('other kinds', async () => {
  const s = setup();
  const { outputs } = await run(s, [
    { request_id: 'x1', kind: 'schedule.nightly', virtual_now: '2026-12-16T10:00:00Z', payload: {} },
    { request_id: 'x2', kind: 'approval.decided', virtual_now: '2026-12-16T10:00:00Z', payload: { approval_id: 'AP-9', decision: 'approved', event_id: 'e1' } },
    { request_id: 'x3', kind: 'refund.settled', virtual_now: '2026-12-16T10:00:00Z', payload: { order_id: 'O-7' } },
    { request_id: 'x4', kind: 'weird.kind', virtual_now: '2026-12-16T10:00:00Z', payload: {} },
  ]);
  assert.deepEqual(outputs.map((o) => o.status), ['handled', 'handled', 'handled', 'rejected']);
});
