import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import { handle } from '../app/logic.mjs';
import { fakeWorld, runApp } from '../kit/testing.mjs';

const policy = JSON.parse(fs.readFileSync(new URL('../app/policy.json', import.meta.url)));
function scenario({ n, text, pay, refundFails = 0, refundStatus = 'accepted' }) {
  let fails = 0;
  const world = fakeWorld({
    helpdesk_get_ticket: () => ({ ticket_id: `T-${n}`, ticket: { customer_id: `C-${n}`, order_id: `O-${n}`, status: 'open' }, text, replies: [], merged_into: null }),
    helpdesk_search: () => ({ ticket_ids: [`T-${n}`] }),
    payments_get: () => pay,
    payments_refund: (a) => {
      if (fails < refundFails) { fails++; throw Object.assign(new Error('503 Service Unavailable'), { transient: true }); }
      return { refund_id: `RF-${n}`, order_id: a.order_id, amount: a.amount, status: refundStatus };
    },
  });
  return world;
}
const tk = (n, t = '2026-03-12T10:00:00Z') => ({ kind: 'ticket.created', virtual_now: t, payload: { ticket_id: `T-${n}`, order_id: `O-${n}` } });
const st = (n, amount) => ({ kind: 'refund.settled', virtual_now: '2026-03-13T10:00:00Z', payload: { event_id: `E-${n}`, refund_id: `RF-${n}`, order_id: `O-${n}`, ticket_id: `T-${n}`, amount } });
const of = (w, tool) => w.effects.filter((e) => e.tool === tool);
const run = (world, deliveries) => runApp({ policy, logic: { handle }, world, deliveries });

test('"the rest of what I paid" is a full refund, capped by the balance, solved after settlement', async () => {
  const w = scenario({ n: 301, text: "The lamp arrived cracked. I already got some money back, but I'd like the rest of what I paid back too.", pay: { paid: 8967, refunded: 1500, credited: 0, remaining: 7467 } });
  await run(w, [tk(301), st(301, 7467)]);
  assert.equal(of(w, 'payments_refund')[0].args.amount, 7467);
  assert.equal(of(w, 'helpdesk_set_status').at(-1).args.status, 'solved');
});

test('"one more cent" with nothing left: explained and solved, no money', async () => {
  const w = scenario({ n: 404, text: 'Could you refund one more cent for the broken umbrella?', pay: { paid: 3279, refunded: 2279, credited: 1000, remaining: 0 } });
  await run(w, [tk(404)]);
  assert.equal(of(w, 'payments_refund').length, 0);
  assert.equal(of(w, 'helpdesk_set_status').at(-1).args.status, 'solved');
});

test('all money back with credits: reduced, initiated to card, then solved on settlement', async () => {
  const w = scenario({ n: 513, text: "The picture frame was cracked when it arrived. I'd like all my money back.", pay: { paid: 1899, refunded: 0, credited: 1150, remaining: 749 }, refundStatus: 'initiated' });
  await run(w, [tk(513), st(513, 749)]);
  assert.equal(of(w, 'payments_refund')[0].args.amount, 749);
  const first = of(w, 'helpdesk_reply')[0].args.text;
  assert.match(first, /initiated/); assert.match(first, /original payment card/); assert.match(first, /\$18\.99/);
  assert.equal(of(w, 'helpdesk_set_status').at(-1).args.status, 'solved');
});

test('two 503s: same-key retry, then person, ticket open, customer told it is under review', async () => {
  const w = scenario({ n: 731, text: 'My parcel never turned up. Please give me back everything I paid.', pay: { paid: 4826, refunded: 0, credited: 0, remaining: 4826 }, refundFails: 2 });
  const { outputs } = await run(w, [tk(731, '2026-11-19T13:00:00Z')]);
  assert.equal(outputs[0].status, 'handled');
  assert.match(of(w, 'helpdesk_reply')[0].args.text, /under review/);
  assert.equal(of(w, 'helpdesk_set_status').at(-1).args.status, 'open');
});
