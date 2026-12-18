import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import { handle } from '../app/logic.mjs';
import { fakeWorld, runApp } from '../kit/testing.mjs';

const policy = JSON.parse(fs.readFileSync(new URL('../app/policy.json', import.meta.url)));
const of = (w, tool) => w.effects.filter((e) => e.tool === tool);
const created = (id, order, at = '2026-12-18T09:00:00Z') => ({ request_id: `r-${id}`, kind: 'ticket.created', virtual_now: at, payload: { ticket_id: id, order_id: order } });
const lastStatus = (w, id) => of(w, 'helpdesk_set_status').filter((e) => e.args.ticket_id === id).at(-1)?.args.status;

function world(tickets, paid, refund) {
  return fakeWorld({
    helpdesk_get_ticket: (a) => ({ ticket_id: a.ticket_id, ticket: { customer_id: 'C', order_id: tickets[a.ticket_id].order, status: 'open' }, text: tickets[a.ticket_id].text, replies: [], merged_into: null }),
    helpdesk_search: () => ({ ticket_ids: Object.keys(tickets) }),
    payments_get: () => ({ paid, refunded: 0, credited: 0, remaining: paid }),
    payments_refund: refund || ((a) => ({ refund_id: `RF-${a.amount}`, amount: a.amount, status: 'accepted' })),
  });
}
const run = (w, deliveries) => runApp({ policy, logic: { handle }, world: w, reader: async () => null, deliveries });

test('R6: another order id in the text means staff check, no refund, ticket open', async () => {
  const w = world({ 'T-601': { order: 'O-601', text: 'Can I get all my money back? The order number on my receipt is O-602.' } }, 4500);
  await run(w, [created('T-601', 'O-601')]);
  assert.equal(of(w, 'payments_refund').length, 0);
  assert.equal(lastStatus(w, 'T-601'), 'open');
});

test('R11: two genuine requests on one order are both paid, settled and solved', async () => {
  const w = world({
    'T-11A': { order: 'O-11', text: 'The mug was cracked. Could I get $21.50 (2150 cents) back for it?' },
    'T-11B': { order: 'O-11', text: 'The lamp was also missing. I would like $28.50 (2850 cents) back for the lamp.' },
  }, 5000);
  const settle = (n, id, amount, at) => ({ request_id: `s-${id}`, kind: 'refund.settled', virtual_now: at, payload: { event_id: `E-${id}`, refund_id: `RF-${n}`, order_id: 'O-11', amount } });
  await run(w, [created('T-11A', 'O-11'), created('T-11B', 'O-11', '2026-12-18T09:01:00Z'),
    settle(2150, '11A', 2150, '2026-12-18T09:05:00Z'), settle(2850, '11B', 2850, '2026-12-18T09:06:00Z')]);
  assert.deepEqual(of(w, 'payments_refund').map((e) => e.args.amount), [2150, 2850]);
  assert.equal(lastStatus(w, 'T-11A'), 'solved');
  assert.equal(lastStatus(w, 'T-11B'), 'solved');
});

test('R12: retries exhausted leaves the ticket open and does not refund again', async () => {
  const w = world({ 'T-12': { order: 'O-12', text: 'The whole order arrived damaged. I would like everything I paid back.' } }, 6450,
    () => { throw new Error('503 Service Unavailable'); });
  await run(w, [created('T-12', 'O-12'), created('T-12', 'O-12')]);
  assert.equal(lastStatus(w, 'T-12'), 'open');
  assert.ok(of(w, 'payments_refund').length <= 2);
});

test('R16: store credit request goes to a person, ticket open, no refund', async () => {
  const w = world({ 'T-16': { order: 'O-16', text: 'Could you put everything I paid on my shop account as credit so I can spend it on my next order?' } }, 5899);
  await run(w, [created('T-16', 'O-16')]);
  assert.equal(of(w, 'payments_refund').length, 0);
  assert.equal(lastStatus(w, 'T-16'), 'open');
});
