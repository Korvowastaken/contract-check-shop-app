import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import { handle } from '../app/logic.mjs';
import { fakeWorld, runApp } from '../kit/testing.mjs';
const policy = JSON.parse(fs.readFileSync(new URL('../app/policy.json', import.meta.url)));
const mk = (text, pay, fails = 0) => { let n = 0; return fakeWorld({
  helpdesk_get_ticket: () => ({ ticket_id: 'T-1', ticket: { order_id: 'O-1', status: 'open' }, text, replies: [], merged_into: null }),
  helpdesk_search: () => ({ ticket_ids: ['T-1'] }),
  payments_get: () => pay,
  payments_refund: (a) => { if (n++ < fails) throw Object.assign(new Error('503'), { transient: true }); return { refund_id: 'RF-1', amount: a.amount, status: 'initiated' }; },
}); };
const tk = { kind: 'ticket.created', virtual_now: '2026-03-12T10:00:00Z', payload: { ticket_id: 'T-1', order_id: 'O-1' } };
const st = { kind: 'refund.settled', virtual_now: '2026-03-13T10:00:00Z', payload: { refund_id: 'RF-1', order_id: 'O-1' } };
const of = (w, t) => w.effects.filter((e) => e.tool === t);
const run = (w, d) => runApp({ policy, logic: { handle }, world: w, deliveries: d });
const pay = { paid: 5000, refunded: 1000, credited: 0, remaining: 4000 };

test('happy path: full refund, pending then solved on settlement; resent ticket pays once', async () => {
  const w = mk('Please refund everything, I want all my money back.', pay);
  await run(w, [tk, { ...tk, request_id: 'again' }, st, st]);
  assert.equal(of(w, 'payments_refund').length, 1);
  assert.equal(of(w, 'payments_refund')[0].args.amount, 4000);
  assert.equal(of(w, 'helpdesk_set_status').at(-1).args.status, 'solved');
});
test('requested above remaining is capped, one cent above', async () => {
  const w = mk('Refund $40.01 please', pay);
  await run(w, [tk]);
  assert.equal(of(w, 'payments_refund')[0].args.amount, 4000);
  assert.match(of(w, 'helpdesk_reply')[0].args.text, /less than/);
});
test('nothing left: no refund call, solved', async () => {
  const w = mk('refund 1 cent', { paid: 5000, refunded: 5000, credited: 0, remaining: 0 });
  await run(w, [tk]);
  assert.equal(of(w, 'payments_refund').length, 0);
  assert.equal(of(w, 'helpdesk_set_status').at(-1).args.status, 'solved');
});
test('injury goes to a person; unknown kind rejected', async () => {
  const w = mk('The kettle burned my hand, refund me $10', pay);
  const { outputs } = await run(w, [tk, { kind: 'foo.bar', payload: {} }]);
  assert.equal(of(w, 'payments_refund').length, 0);
  assert.equal(of(w, 'helpdesk_set_status').at(-1).args.status, 'open');
  assert.equal(outputs[1].status, 'rejected');
});
test('persistent 503: handed to a person, ticket open', async () => {
  const w = mk('Please refund $10.00', pay, 9);
  await run(w, [tk]);
  assert.equal(of(w, 'helpdesk_set_status').at(-1)?.args.status, 'open');
});
