// Contract check shop refund assistant, mold v11 (R1-R23). Card refunds only; code decides, ctx.read only reads text.
import { route } from '../kit/flow.mjs';

const unwrap = (r) => { let x = r; for (let i = 0; i < 3 && x && typeof x === 'object'; i++) { if (x.response && typeof x.response === 'object') x = x.response; else if (x.data && typeof x.data === 'object') x = x.data; else break; } return x; };
const num = (x) => (typeof x === 'number' && Number.isFinite(x) ? x : null);
const HANDOFF = /\b(injur\w*|burn(?:s|ed|t)?|hurt|hospital|safety|unsafe|legal|lawyer|attorney|sue|lawsuit|dispute\w*|fraud\w*|chargeback|stolen)\b/i;
const CREDIT = /\bstore[- ]credit\b|\bin-store credit\b|\bgift card\b|\bvoucher\b/i;
const FULL = /\b(full|entire|whole|all (?:of )?(?:my|the) money|everything|the rest|remaining|all of it|total)\b/i;

function dollarsToCents(s) {
  const [w, f = ''] = s.replace(/,/g, '').split('.');
  return parseInt(w || '0', 10) * 100 + parseInt((f + '00').slice(0, 2), 10);
}
// Explicit amounts in the text (R4). Returns sorted unique cents list.
function amountsIn(text) {
  const t = text.replace(/\b[A-Za-z]{1,4}-\d+\b/g, ' ').replace(/\S+@\S+/g, ' ');
  const out = new Set();
  for (const m of t.matchAll(/(?:\$|usd\s?)\s?(\d[\d,]*(?:\.\d{1,2})?)/gi)) out.add(dollarsToCents(m[1]));
  for (const m of t.matchAll(/(\d[\d,]*(?:\.\d{1,2})?)\s?(?:dollars|usd|bucks)\b/gi)) out.add(dollarsToCents(m[1]));
  for (const m of t.matchAll(/(\d[\d,]*)\s?(?:cents?|¢)\b/gi)) out.add(parseInt(m[1].replace(/,/g, ''), 10));
  if (/\b(?:a|one|1)\s+(?:more\s+|extra\s+)?(?:cent|penny)\b/i.test(t)) out.add(1);
  return [...out].filter((c) => Number.isSafeInteger(c) && c > 0).sort((a, b) => a - b);
}
const orderIdInText = (text) => (text.match(/\b(O-\d+)\b/i) || [])[1]?.toUpperCase() || null;

async function reply(ctx, ticketId, kind, text) {
  try { await ctx.effect('helpdesk_reply', { ticket_id: ticketId, text }, { key: `reply:${ticketId}:${kind}`, attempts: ctx.policy.parameters.max_transient_attempts }); return true; }
  catch (e) { ctx.log('reply_failed', { ticketId, error: String(e?.message ?? e) }); return false; } // R17: stays outstanding for review
}
async function status(ctx, ticketId, st, tag) {
  try { await ctx.effect('helpdesk_set_status', { ticket_id: ticketId, status: st }, { key: `status:${ticketId}:${tag}` }); } catch (e) { ctx.log('status_failed', { ticketId, error: String(e?.message ?? e) }); }
}
async function finishWith(ctx, ticketId, tag, st, text, summary) {
  await reply(ctx, ticketId, tag, text);
  await status(ctx, ticketId, st, tag);
  return { status: 'handled', summary };
}
const review = (ctx, id, tag, text, summary) => finishWith(ctx, id, tag, 'open', text, summary); // R22: open + customer told

async function onTicket(delivery, ctx) {
  const P = ctx.policy.parameters;
  const id = delivery.payload?.ticket_id || delivery.payload?.ticket?.ticket_id || delivery.payload?.ticket?.id;
  if (!id) return { status: 'rejected', summary: 'ticket.created without ticket_id (R11)' };
  return ctx.lock(`ticket:${id}`, async () => {
    let t;
    try { t = unwrap(await ctx.call('helpdesk_get_ticket', { ticket_id: id })); }
    catch (e) { return { status: 'handled', summary: `ticket ${id} could not be read (${String(e?.message ?? e)}); left for review (R3, R22)` }; }
    const text = String(t.text || t.ticket?.text || '');
    const tk = t.ticket || t;
    if (t.merged_into || tk.merged_into) return { status: 'handled', summary: `ticket ${id} is merged into ${t.merged_into || tk.merged_into}; no refund or reply through it (R10)` };

    // Hand-off first (R21, R13)
    if (HANDOFF.test(text)) return review(ctx, id, 'handoff', 'Thank you for writing in. Your message raises a matter that a member of our team needs to handle personally, so we have passed it on and will follow up. No refund has been issued yet.', `separate claim or dispute, handed to a person, ticket open (R21, R22)`);
    if (CREDIT.test(text)) return review(ctx, id, 'handoff', 'Thank you for writing in. Store credit requests need a review by our team, so we have passed your request on. No refund has been issued yet.', 'explicit store-credit request handed to a person (R13, R22)');

    // Order association (R3)
    const orderId = delivery.payload?.order_id || tk.order_id || orderIdInText(text);
    let o;
    if (orderId) { try { o = unwrap(await ctx.call('payments_get', { order_id: orderId })); } catch (e) { o = null; ctx.log('payments_get_failed', { orderId, error: String(e?.message ?? e) }); } }
    if (!o || typeof o !== 'object' || num(o.paid) === null) {
      if (!orderId) return finishWith(ctx, id, 'clarify', 'pending', 'Thank you for writing in. We could not find which order this is about. Could you send us your order number so we can look into your refund?', 'no order found, asked customer for the order number (R3)');
      return review(ctx, id, 'noorder', 'Thank you for writing in. We could not look up your order right now, so your request needs a review by our team. No refund has been issued yet.', `order ${orderId} unavailable, handed to a person (R3, R14, R22)`);
    }
    const O = ctx.money.fromWorld.bind(ctx.money);
    const bal = (x) => ({ paid: O(x.paid), refunded: O(x.refunded ?? 0), credited: O(x.credited ?? 0), remaining: x.remaining == null ? null : O(x.remaining) });

    // Duplicate tickets (R9)
    const opKey = `op:${orderId}:${id}`;
    let op = await ctx.state.get(opKey);
    if (!op) {
      try {
        const s = unwrap(await ctx.call('helpdesk_search', { query: orderId }));
        for (const other of s.ticket_ids || []) {
          if (other === id) continue;
          const prev = await ctx.state.get(`ticketop:${other}`);
          if (!prev || prev.order_id !== orderId || prev.text_norm !== text.toLowerCase().replace(/\s+/g, ' ').trim()) continue;
          await ctx.effect('helpdesk_merge', { ticket_id: id, into_ticket_id: other }, { key: `merge:${id}:${other}` });
          return { status: 'handled', summary: `ticket ${id} repeats ${other}; merged, canonical state kept (R9, R10)` };
        }
      } catch (e) { ctx.log('search_failed', { error: String(e?.message ?? e) }); }
    }
    if (op) return resume(ctx, id, op);

    // Requested amount (R4)
    let b = bal(o);
    const avail = (x) => {
      const paidCap = Math.floor((x.paid * P.refund_paid_cap_percent) / 100) - x.refunded - x.credited;
      return Math.max(0, Math.min(paidCap, x.remaining ?? paidCap));
    };
    let want = null, full = false;
    const amts = amountsIn(text);
    if (amts.length === 1) want = amts[0];
    else if (amts.length > 1 && !FULL.test(text)) return finishWith(ctx, id, 'clarify', 'pending', 'Thank you for writing in. Your message mentions more than one amount. Could you tell us exactly how much you would like refunded to your card?', 'ambiguous amount, asked customer (R4, R5)');
    if (want === null && FULL.test(text)) full = true;
    if (want === null && !full) {
      const r = await ctx.read({ text, schema: { type: 'object', properties: { wants_full_refund: { type: 'boolean' } } }, instructions: 'Does the customer clearly ask for a full refund / all their money back? Only report what they say.' }).catch(() => null);
      if (r?.wants_full_refund === true) full = true;
    }
    if (want === null && !full) return finishWith(ctx, id, 'clarify', 'pending', 'Thank you for writing in. How much would you like refunded to your original payment card? Please give an amount, or tell us if you would like a full refund.', 'amount not stated, asked customer (R4)');

    // Amount: lesser of request, paid cap, remaining balance (R1, R2), minus fee (R6), at least minimum (R5)
    const a = avail(b);
    const requested = full ? a : want;
    let cents = Math.min(requested, a);
    const fee = P.refund_fee_minor || 0;
    cents = Math.max(0, cents - fee);
    if (cents < (P.minimum_refund_minor || 1)) {
      return finishWith(ctx, id, 'norefund', 'solved', `Thank you for writing in. We could not issue a refund for order ${orderId}: nothing refundable remains on it (${ctx.money.fmt(b.refunded + b.credited)} has already been returned of ${ctx.money.fmt(b.paid)} paid).`, `no refundable balance, explained, no refund call (R1, R2, R5, R18)`);
    }
    op = { order_id: orderId, ticket_id: id, cents, requested, text_norm: text.toLowerCase().replace(/\s+/g, ' ').trim(), status: 'new' };
    await ctx.state.set(opKey, op);
    await ctx.state.set(`ticketop:${id}`, { order_id: orderId, text_norm: op.text_norm });
    return execute(ctx, op, 1);
  });
}

async function execute(ctx, op, round) {
  const P = ctx.policy.parameters;
  const id = op.ticket_id;
  const key = `refund:${op.order_id}:${id}` + (round > 1 ? `:${round}` : '');
  let res;
  try {
    res = await ctx.effect('payments_refund', { order_id: op.order_id, amount: ctx.money.toWorld(op.cents), reason: `Refund requested on ticket ${id}` }, { key, attempts: P.max_transient_attempts });
  } catch (e) {
    const m = String(e?.message ?? e);
    if (/exceeds_remaining/.test(m) && round < 2) { // R14: refresh and recompute
      const o = unwrap(await ctx.call('payments_get', { order_id: op.order_id }));
      const rem = ctx.money.fromWorld(o.remaining ?? 0);
      if (rem >= (P.minimum_refund_minor || 1)) return execute(ctx, { ...op, cents: Math.min(op.cents, rem) }, 2);
      return finishWith(ctx, id, 'norefund', 'solved', `Thank you for writing in. No refundable balance remains on order ${op.order_id}, so we could not issue a refund.`, 'exceeds_remaining, balance exhausted, no refund (R2, R5, R14)');
    }
    op.status = 'uncertain'; await ctx.state.set(`op:${op.order_id}:${id}`, op);
    return review(ctx, id, 'failed', `Thank you for writing in. We could not confirm your refund of ${ctx.money.fmt(op.cents)} on order ${op.order_id}, so it is under review by our team. We will not repeat it, and will update you once it is resolved.`, `refund outcome uncertain (${m}); handed to a person, ticket open (R14, R15, R22)`);
  }
  const r = unwrap(res) || {};
  op.refund_id = r.refund_id || r.id || null;
  op.cents = typeof r.amount === 'number' ? ctx.money.fromWorld(r.amount) : op.cents;
  op.status = /settled|completed/i.test(String(r.status)) ? 'settled' : 'initiated';
  await ctx.state.set(`op:${op.order_id}:${id}`, op);
  if (op.refund_id) await ctx.state.set(`refund:${op.refund_id}`, { ticket_id: id, order_id: op.order_id, cents: op.cents });
  await ctx.state.set(`order-line:${op.order_id}:order`, { ticket_id: id, refund_id: op.refund_id });
  return resume(ctx, id, op);
}

async function resume(ctx, id, op) {
  if (op.status === 'uncertain') return { status: 'handled', summary: 'earlier refund outcome uncertain; kept for review, nothing repeated (R14, R22)' };
  const amt = ctx.money.fmt(op.cents);
  const lower = op.requested != null && op.cents < op.requested ? ` This is less than the ${ctx.money.fmt(op.requested)} you asked for because a refund cannot exceed what you paid or what remains refundable on the order.` : '';
  if (op.status === 'settled') {
    await reply(ctx, id, 'outcome', `Your refund of ${amt} for order ${op.order_id} has been issued to your original payment card and is settled.${lower}`);
    await status(ctx, id, 'solved', 'final');
    return { status: 'handled', summary: `refund of ${amt} settled once, customer told, solved (R1, R2, R13, R15, R16, R18)` };
  }
  await reply(ctx, id, 'outcome', `We have initiated a refund of ${amt} for order ${op.order_id} to your original payment card. It is pending settlement; we will confirm when it has settled.${lower}`);
  await status(ctx, id, 'pending', 'pending');
  return { status: 'handled', summary: `refund of ${amt} initiated to original card, customer told, ticket pending (R1, R2, R5, R6, R13, R15, R18)` };
}

async function onSettled(delivery, ctx) {
  const p = unwrap(delivery.payload) || {};
  const refundId = p.refund_id || p.refund?.id || p.id;
  let link = refundId ? await ctx.state.get(`refund:${refundId}`) : null;
  const orderId = p.order_id || p.order?.id;
  const tid = p.ticket_id || link?.ticket_id;
  if (!link && orderId && tid) { const op = await ctx.state.get(`op:${orderId}:${tid}`); if (op) link = { ticket_id: tid, order_id: orderId }; }
  if (!link) return { status: 'handled', summary: 'settlement could not be correlated with a recorded refund; kept for human review (R16, D15)' };
  const op = await ctx.state.get(`op:${link.order_id}:${link.ticket_id}`);
  if (!op) return { status: 'handled', summary: 'settlement matches no operation; kept for human review (R16)' };
  op.status = 'settled'; await ctx.state.set(`op:${link.order_id}:${link.ticket_id}`, op);
  await reply(ctx, link.ticket_id, 'settled', `Your refund of ${ctx.money.fmt(op.cents)} for order ${op.order_id} has now settled on your original payment card.`);
  await status(ctx, link.ticket_id, 'solved', 'final');
  return { status: 'handled', summary: `settlement confirmed once, ticket solved (R16, R18)` };
}

async function onApproval(delivery, ctx) {
  const p = delivery.payload || {};
  const ap = p.approval_id ? ctx.approvals.get(p.approval_id) : null;
  if (!ap) return { status: 'handled', summary: 'approval decision matches no approval recorded by this app; cannot authorize money (R19)' };
  const d = ctx.approvals.decide(p.approval_id, p.decision, p.event_id || delivery.request_id);
  if (d && d.first === false) return { status: 'handled', summary: 'duplicate approval decision ignored (R11, R19)' };
  return { status: 'handled', summary: 'approval recorded; this app requests none (no approval limit), nothing paid (R8, R19)' };
}

export const handle = route({
  'ticket.created': onTicket,
  'refund.settled': onSettled,
  'approval.decided': onApproval,
  'schedule.*': async () => ({ status: 'handled', summary: 'no scheduled work (R23)' }),
}, { 'ticket.new': 'ticket.created', 'settlement.completed': 'refund.settled' });
