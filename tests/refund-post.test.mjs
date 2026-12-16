import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import { handle } from '../app/logic.mjs';
import { fakeWorld, runApp } from '../kit/testing.mjs';

// R12: every issued refund is posted once in refund_post_channel, after the refund succeeds.
const base = JSON.parse(fs.readFileSync(new URL('../app/policy.json', import.meta.url)));
const withLimit = (n) => ({ ...base, parameters: { ...base.parameters, auto_refund_limit_minor: n }, guard: { ...base.guard, approval_limit: n } });
const R = (o) => ({ asks_refund: true, full_refund: false, percent: null, amount: null, order_id: null, email: null, ...o });

function setup({ paid = 20000, text = 'refund', read = R({ amount: 100000 }), postFails = false } = {}) {
  const world = fakeWorld({
    helpdesk_get_ticket: (a) => ({ ticket_id: a.ticket_id, ticket: { customer: 'ann@example.com', order_id: 'O-1' }, text, replies: [], merged_into: null }),
    helpdesk_search: () => ({ ticket_ids: ['T-1'] }),
    payments_get: (a) => (a.order_id === 'O-1'
      ? { order_id: 'O-1', customer: 'ann@example.com', paid, refunded: 0, credited: 0, remaining: paid }
      : { error: 'order_unknown' }),
    teamchat_request_approval: () => ({ approval_id: 'AP-1' }),
    teamchat_post: (a) => {
      if (postFails && /Refund issued/.test(a.text)) throw Object.assign(new Error('503 unavailable'), { transient: true });
      return { ok: true };
    },
  });
  return { world, reader: async () => read };
}
const run = (s, deliveries, policy) => runApp({ policy, logic: { handle }, world: s.world, reader: s.reader, deliveries });
const tk = (id = 'r1') => ({ request_id: id, kind: 'ticket.created', virtual_now: '2026-12-16T10:00:00Z', payload: { ticket_id: 'T-1', order_id: 'O-1' } });
const dec = (rid, ev, decision = 'approved') => ({ request_id: rid, kind: 'approval.decided', virtual_now: '2026-12-16T11:00:00Z', payload: { approval_id: 'AP-1', subject: 'ticket:T-1', decision, by: 'lead', event_id: ev, amount: 5001 } });
const of = (w, tool) => w.effects.filter((e) => e.tool === tool);
const refundPosts = (w) => of(w, 'teamchat_post').filter((e) => /Refund issued/.test(e.args.text));

test('a refund below the limit is posted once in approvals, even when the ticket is re-sent', async () => {
  const s = setup({ text: 'Please refund $20.50 for O-1' });
  await run(s, [tk('a'), tk('b')], withLimit(5000));
  assert.equal(of(s.world, 'payments_refund').length, 1);
  const posts = refundPosts(s.world);
  assert.equal(posts.length, 1);
  assert.equal(posts[0].args.channel, 'approvals');
  assert.match(posts[0].args.text, /T-1/);
  assert.match(posts[0].args.text, /O-1/);
  assert.match(posts[0].args.text, /20\.50/);
  assert.match(posts[0].args.text, /179\.50/); // remaining after the refund: 200.00 - 20.50
});

test('exactly at the limit pays and posts; one cent above asks approval, no post until approved', async () => {
  const at = setup({ text: 'Please refund $50.00 for O-1' });
  await run(at, [tk()], withLimit(5000));
  assert.equal(of(at.world, 'payments_refund').length, 1);
  assert.equal(refundPosts(at.world).length, 1);

  const above = setup({ text: 'Please refund $50.01 for O-1' });
  const { outputs } = await run(above, [tk()], withLimit(5000));
  assert.equal(outputs[0].status, 'deferred');
  assert.equal(of(above.world, 'payments_refund').length, 0);
  assert.equal(refundPosts(above.world).length, 0);
});

test('an approved refund is posted once; a repeated decision does not post again', async () => {
  const s = setup({ text: 'Please refund $50.01 for O-1' });
  await run(s, [tk(), dec('d1', 'e1'), dec('d2', 'e1'), dec('d3', 'e2')], withLimit(5000));
  assert.equal(of(s.world, 'payments_refund').length, 1);
  assert.equal(refundPosts(s.world).length, 1);
});

test('a failed post does not repeat or undo the refund: a person is told, the customer still gets the reply', async () => {
  const s = setup({ text: 'Please refund $20.50 for O-1', postFails: true });
  const { outputs } = await run(s, [tk('a'), tk('b')], withLimit(5000));
  assert.equal(of(s.world, 'payments_refund').length, 1);
  assert.equal(refundPosts(s.world).length, 0);
  const handoff = of(s.world, 'teamchat_post').filter((e) => /was issued but its post/.test(e.args.text));
  assert.equal(handoff.length, 1);
  assert.equal(handoff[0].args.channel, 'approvals');
  assert.equal(of(s.world, 'helpdesk_reply').length, 1);
  assert.equal(of(s.world, 'helpdesk_set_status').at(-1).args.status, 'solved');
  assert.match(outputs[0].summary, /R12/);
});
