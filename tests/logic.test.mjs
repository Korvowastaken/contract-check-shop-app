import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import { handle } from '../app/logic.mjs';
import { fakeWorld, runApp } from '../kit/testing.mjs';

const base = JSON.parse(fs.readFileSync(new URL('../app/policy.json', import.meta.url)));
const withLimit = (n) => ({ ...base, parameters: { ...base.parameters, approval_limit: n }, guard: { ...base.guard, approval_limit: n } });
const R = (o) => ({ asks_refund: true, full_refund: false, percent: null, amount: null, order_id: null, email: null, ...o });

function setup({ paid = 20000, refunded = 0, credited = 0, text = 'refund', read, extra = {} } = {}) {
  const world = fakeWorld({
    helpdesk_get_ticket: (a) => extra[a.ticket_id] ?? ({ ticket_id: a.ticket_id, ticket: { customer: 'ann@example.com', order_id: 'O-1' }, text, replies: [], merged_into: null }),
    helpdesk_search: () => ({ ticket_ids: ['T-1', ...Object.keys(extra)] }),
    payments_get: (a) => (a.order_id === 'O-1'
      ? { order_id: 'O-1', customer: 'ann@example.com', paid, refunded, credited, remaining: paid - refunded - credited }
      : { error: 'order_unknown' }),
    teamchat_request_approval: () => ({ approval_id: 'AP-1' }),
  });
  return { world, reader: async () => read };
}
const run = (s, deliveries, policy = withLimit(5000)) => runApp({ policy, logic: { handle }, world: s.world, reader: s.reader, deliveries });
const tk = (id = 'r1', ticket = 'T-1') => ({ request_id: id, kind: 'ticket.created', virtual_now: '2026-12-16T10:00:00Z', payload: { ticket_id: ticket, order_id: 'O-1' } });
const dec = (rid, ev, decision = 'approved') => ({ request_id: rid, kind: 'approval.decided', virtual_now: '2026-12-16T11:00:00Z', payload: { approval_id: 'AP-1', subject: 'T-1', decision, by: 'lead', event_id: ev } });
const of = (w, tool) => w.effects.filter((e) => e.tool === tool);

test('unknown kind is rejected; refund.settled and reminder are handled', async () => {
  const s = setup();
  const { outputs } = await run(s, [{ kind: 'foo.bar', payload: {} }, { kind: 'refund.settled', payload: { order_id: 'O-1', amount: 5 } }, { kind: 'schedule.approval_reminder', payload: {} }]);
  assert.equal(outputs[0].status, 'rejected');
  assert.match(outputs[0].summary, /foo\.bar/);
  assert.equal(outputs[1].status, 'handled');
  assert.equal(outputs[2].status, 'handled');
  assert.equal(of(s.world, 'helpdesk_reply').length, 0);
});

test('below the limit pays once even when re-sent, then solved', async () => {
  const s = setup({ read: R({ amount: 20.5 }) });
  await run(s, [tk('a'), tk('b')]);
  assert.equal(of(s.world, 'payments_refund').length, 1);
  assert.equal(of(s.world, 'payments_refund')[0].args.amount, 2050);
  assert.equal(of(s.world, 'helpdesk_set_status')[0].args.status, 'solved');
});

test('at the limit asks approval; one cent below pays; approval twice pays once', async () => {
  const s = setup({ read: R({ amount: 50 }) });
  const { outputs } = await run(s, [tk(), dec('d1', 'e1'), dec('d2', 'e2')]);
  assert.equal(outputs[0].status, 'deferred');
  assert.equal(of(s.world, 'teamchat_request_approval')[0].args.amount, 5000);
  assert.equal(of(s.world, 'payments_refund').length, 1);
  const s2 = setup({ read: R({ amount: 49.99 }) });
  await run(s2, [tk()]);
  assert.equal(of(s2.world, 'payments_refund').length, 1);
});

test('ask above remaining is capped; rejection pays nothing', async () => {
  const s = setup({ paid: 5000, refunded: 2000, credited: 1000, read: R({ amount: 30 }) });
  const { outputs } = await run(s, [tk(), dec('d', 'E1', 'rejected')], withLimit(0));
  assert.equal(of(s.world, 'teamchat_request_approval')[0].args.amount, 2000);
  assert.equal(of(s.world, 'payments_refund').length, 0);
  assert.equal(outputs[1].status, 'handled');
});

test('order of another customer: asks for order id and email, pending, no refund', async () => {
  const other = { ticket_id: 'T-2', ticket: { customer: 'bob@example.com', order_id: 'O-1' }, text: 'refund', replies: [], merged_into: null };
  const s = setup({ read: R({ amount: 10 }), extra: { 'T-2': other } });
  const { outputs } = await run(s, [tk('x', 'T-2')]);
  assert.equal(of(s.world, 'payments_refund').length, 0);
  assert.equal(of(s.world, 'helpdesk_set_status').at(-1).args.status, 'pending');
  assert.equal(outputs[0].status, 'handled');
});

test('fraud wording goes to a person, ticket open', async () => {
  const s = setup({ text: 'this is fraud', read: R({ amount: 10 }) });
  await run(s, [tk()]);
  assert.equal(of(s.world, 'payments_refund').length, 0);
  assert.equal(of(s.world, 'teamchat_post').length, 1);
  assert.equal(of(s.world, 'helpdesk_set_status').at(-1).args.status, 'open');
});
