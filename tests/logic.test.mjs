import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import { handle } from '../app/logic.mjs';
import { fakeWorld, runApp } from '../kit/testing.mjs';

const base = JSON.parse(fs.readFileSync(new URL('../app/policy.json', import.meta.url)));
// Tests use a limit of 5000; the shipped default (0) is checked in its own test.
const policy = { ...base, parameters: { ...base.parameters, auto_refund_limit: 5000 }, guard: { ...base.guard, approval_limit: 5000 } };

function setup({ paid = 200, refunded = 0, text = 'refund', read, order = 'O-1', merged = null } = {}) {
  const world = fakeWorld({
    helpdesk_get_ticket: () => ({ ticket_id: 'T-1', ticket: { order_id: order }, text, replies: [], merged_into: merged }),
    payments_get: (a) => (a.order_id === 'O-1' ? { order_id: 'O-1', paid, refunded, credited: 0, remaining: paid - refunded } : { error: 'order_unknown' }),
    teamchat_request_approval: () => ({ approval_id: 'AP-1' }),
    teamchat_get_approval: () => ({ status: 'approved' }),
  });
  const reader = async () => read;
  return { world, reader };
}
const run = (s, deliveries) => runApp({ policy, logic: { handle }, world: s.world, reader: s.reader, deliveries });
const tk = (id = 'r1') => ({ request_id: id, kind: 'ticket.created', virtual_now: '2026-12-16T10:00:00Z', payload: { ticket_id: 'T-1', order_id: 'O-1' } });
const refunds = (w) => w.effects.filter((e) => e.tool === 'payments_refund');
const replies = (w) => w.effects.filter((e) => e.tool === 'helpdesk_reply');

test('unknown kind is rejected', async () => {
  const s = setup();
  const { outputs } = await run(s, [{ kind: 'foo.bar', payload: {} }]);
  assert.equal(outputs[0].status, 'rejected');
});

test('refund.settled is acknowledged', async () => {
  const s = setup();
  const { outputs } = await run(s, [{ kind: 'refund.settled', payload: { order_id: 'O-1' } }]);
  assert.equal(outputs[0].status, 'handled');
});

test('small refund pays once, even when re-sent', async () => {
  const s = setup({ read: { asks_refund: true, full_refund: false, amount: 20.5, order_id: null, email: null } });
  await run(s, [tk('a'), tk('b')]);
  assert.equal(refunds(s.world).length, 1);
  assert.equal(refunds(s.world)[0].args.amount, 20.5);
  assert.equal(replies(s.world).length, 1);
});

test('amount above remaining is not refunded', async () => {
  const s = setup({ paid: 100, refunded: 80, read: { asks_refund: true, full_refund: false, amount: 50, order_id: null, email: null } });
  await run(s, [tk()]);
  assert.equal(refunds(s.world).length, 0);
  assert.equal(replies(s.world).length, 1);
});

test('full refund uses what is left', async () => {
  const s = setup({ paid: 100, refunded: 30, read: { asks_refund: true, full_refund: true, amount: null, order_id: null, email: null } });
  await run(s, [tk()]);
  assert.equal(refunds(s.world)[0].args.amount, 70);
});

test('exactly at the limit asks approval, then approved pays once', async () => {
  const s = setup({ paid: 20000, read: { asks_refund: true, full_refund: false, amount: 5000, order_id: null, email: null } });
  const dec = (rid, ev) => ({ request_id: rid, kind: 'approval.decided', virtual_now: '2026-12-16T11:00:00Z', payload: { approval_id: 'AP-1', decision: 'approved', event_id: ev } });
  const { outputs } = await run(s, [tk(), dec('d1', 'e1'), dec('d2', 'e2'), tk('again')]);
  assert.equal(outputs[0].status, 'deferred');
  assert.equal(outputs[1].status, 'handled');
  const ap = s.world.effects.find((e) => e.tool === 'teamchat_request_approval');
  assert.equal(ap.args.amount, 5000);
  assert.equal(refunds(s.world).length, 1);
  assert.equal(replies(s.world).length, 2); // awaiting + decision
});

test('rejected decision: no refund', async () => {
  const s = setup({ paid: 20000, read: { asks_refund: true, full_refund: false, amount: 6000, order_id: null, email: null } });
  s.world.calls.length = 0;
  const dec = { request_id: 'd1', kind: 'approval.decided', virtual_now: '2026-12-16T11:00:00Z', payload: { approval_id: 'AP-1', decision: 'rejected', event_id: 'e1' } };
  const orig = s.world.call;
  s.world.call = (t, a) => (t === 'teamchat_get_approval' ? { status: 'rejected' } : orig(t, a));
  await run(s, [tk(), dec]);
  assert.equal(refunds(s.world).length, 0);
});

test('one cent below the limit pays directly', async () => {
  const s = setup({ paid: 20000, read: { asks_refund: true, full_refund: false, amount: 4999.99, order_id: null, email: null } });
  const { outputs } = await run(s, [tk()]);
  assert.equal(outputs[0].status, 'handled');
  assert.equal(refunds(s.world).length, 1);
});

test('merged ticket gets no reply', async () => {
  const s = setup({ merged: 'T-9', read: { asks_refund: true, full_refund: false, amount: 10, order_id: null, email: null } });
  await run(s, [tk()]);
  assert.equal(replies(s.world).filter((r) => r.args.ticket_id === 'T-1').length, 0);
});

test('unknown order asks the customer, no refund', async () => {
  const s = setup({ order: 'O-X', read: { asks_refund: true, full_refund: false, amount: 10, order_id: null, email: null } });
  const d = tk(); d.payload.order_id = 'O-X';
  await run(s, [d]);
  assert.equal(refunds(s.world).length, 0);
  assert.equal(replies(s.world).length, 1);
});

test('refund failing with a 5xx stops after the retry budget and hands to a person', async () => {
  const s = setup({ paid: 200, read: { asks_refund: true, full_refund: false, percent: null, amount: 20, order_id: null, email: null } });
  let tries = 0;
  const orig = s.world.call;
  s.world.call = async (t, a) => {
    if (t === 'payments_refund') { tries++; throw Object.assign(new Error('503'), { transient: true, status: 503 }); }
    return orig(t, a);
  };
  const { outputs } = await run(s, [tk()]);
  assert.ok(tries <= 4, `tries=${tries}`);
  assert.equal(outputs[0].status, 'handled');
  assert.equal(replies(s.world).length, 0);
  assert.ok(s.world.effects.some((e) => e.tool === 'teamchat_post'));
});

test('percent of the order is rounded down in cents', async () => {
  const s = setup({ paid: 33.33, read: { asks_refund: true, full_refund: false, percent: 50, amount: null, order_id: null, email: null } });
  await run(s, [tk()]);
  assert.equal(refunds(s.world)[0].args.amount, 16.66);
});

test('replies cite rule ids and are signed', async () => {
  const s = setup({ read: { asks_refund: true, full_refund: false, percent: null, amount: 20, order_id: null, email: null } });
  await run(s, [tk()]);
  const t = replies(s.world)[0].args.text;
  assert.match(t, /R5/);
  assert.match(t, /The support team/);
});

test('reply says ticket_merged before an approval: no approval request, no refund (R6)', async () => {
  const s = setup({ paid: 20000, read: { asks_refund: true, full_refund: false, amount: 5000, order_id: null, email: null } });
  s.world.call = ((orig) => (t, a) => {
    if (t === 'helpdesk_reply') return { error: 'ticket_merged' };
    return orig(t, a);
  })(s.world.call.bind(s.world));
  const { outputs } = await run(s, [tk()]);
  assert.equal(outputs[0].status, 'handled');
  assert.equal(s.world.effects.filter((e) => e.tool === 'teamchat_request_approval').length, 0);
  assert.equal(refunds(s.world).length, 0);
});

test('default limit 0 sends every refund to approval', async () => {
  const s = setup({ read: { asks_refund: true, full_refund: false, amount: 1, order_id: null, email: null } });
  const { outputs } = await runApp({ policy: base, logic: { handle }, world: s.world, reader: s.reader, deliveries: [tk()] });
  assert.equal(outputs[0].status, 'deferred');
  assert.equal(refunds(s.world).length, 0);
});
