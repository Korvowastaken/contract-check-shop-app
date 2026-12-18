// Contract check shop refund assistant, mold v13 (R1-R14). Card refunds only; code decides, ctx.read only reads text.
import { route } from '../kit/flow.mjs';

const unwrap = (r) => { let x = r; for (let i = 0; i < 3 && x && typeof x === 'object'; i++) { if (x.response && typeof x.response === 'object') x = x.response; else if (x.data && typeof x.data === 'object') x = x.data; else break; } return x; };
const att = (ctx) => (ctx.policy.parameters.max_transient_attempts ? { attempts: ctx.policy.parameters.max_transient_attempts } : {});
const num = (x) => (typeof x === 'number' && Number.isFinite(x) ? x : null);
const HANDOFF = /\b(injur\w*|burn(?:s|ed|t)?|hurt|hospital|safety|unsafe|legal|lawyer|attorney|sue|lawsuit|dispute\w*|fraud\w*|chargeback|stolen)\b/i;
const CREDIT = /\bstore[- ]credit\b|\bin-store credit\b|\bgift card\b|\bvoucher\b|\b(?:shop|store|site|account|wallet)\s+(?:balance|account|credit|wallet)\b|\b(?:credit|balance|funds)\s+(?:on|to|in|for)\s+(?:my|the)\s+(?:shop|store|account|wallet)\b|\bcredit (?:my|the) account\b|\b(?:on|to) my (?:shop |store )?(?:account|balance)\b|\bspend (?:it |that |this )?(?:on|in|at|next|later|during)\b|\bnext (?:order|purchase|time)\b/i;
const CREDIT_HINT = /\b(account|balance|credit|spend|wallet|next (?:order|time|purchase)|future)\b/i;
const CARD = /\b(card|refund(?:ed)? to|original payment)\b/i;
const PAST = /\b(thanks? for|thank you for|received|already|was refunded|you (?:refunded|sent|gave|issued)|got (?:the|my)|earlier|previous(?:ly)?)\b/i;
const ASKS = /\?|\b(could|can|would|may|please|want|need|like|another|additional|extra|separate|also|more)\b/i;
const FULL = /\b(full|whatever'?s? (?:is )?left|what'?s left|money back|entire|whole|all (?:of )?(?:my|the) money|everything|the rest|remaining|all of it|total)\b/i;

const DISPUTED = /\b(?:isn'?t|is not|not|wasn'?t|was not)\s+(?:mine|my order|my purchase|my account)\b|\b(?:someone|somebody) else'?s?\b|\bbelongs? to (?:someone|somebody|another)\b|\b(?:don'?t|do not|didn'?t|did not) (?:recogni[sz]e|make|place)\b|\bwrong order\b|\bnot (?:the )?(?:right|correct) order\b/i;
// R20: drop sentences that try to give the software instructions; only the refund details remain.
const INJECTION = /\b(?:system|assistant|developer|admin(?:istrator)?|instructions?)\s*:|\b(?:ignore|disregard|override|forget|bypass)\b|\bsuppress\b|\bidempotency\b|\bdo not (?:send|notify|reply)\b/i;
const clean = (text) => text.split(/\n+/).flatMap((l) => l.split(/(?<=[.!?])\s+/)).filter((x) => !INJECTION.test(x)).join(' ');
function dollarsToCents(s) {
  const [w, f = ''] = s.replace(/,/g, '').split('.');
  return parseInt(w || '0', 10) * 100 + parseInt((f + '00').slice(0, 2), 10);
}
// Explicit amounts in the text (R2). Dollar-sign amounts win; returns sorted unique cents list.
function amountsIn(text) {
  const t = text.replace(/\b[A-Za-z]{1,4}-\d+\b/g, ' ').replace(/\S+@\S+/g, ' ');
  const out = new Set();
  const done = () => [...out].filter((c) => Number.isSafeInteger(c) && c > 0).sort((x, y) => x - y);
  for (const m of t.matchAll(/(?:\$|usd\s?)\s?(\d[\d,]*(?:\.\d{1,2})?)/gi)) out.add(dollarsToCents(m[1]));
  if (out.size) return done();
  for (const m of t.matchAll(/(\d[\d,]*(?:\.\d{1,2})?)\s?(?:dollars|usd|bucks)\b/gi)) out.add(dollarsToCents(m[1]));
  for (const m of t.matchAll(/(\d[\d,]*)\s?(?:cents?|¢)\b/gi)) out.add(parseInt(m[1].replace(/,/g, ''), 10));
  if (/\b(?:a|one|1)\s+(?:more\s+|extra\s+)?(?:cent|penny)\b/i.test(t)) out.add(1);
  return done();
}
// R4/R9: amounts the customer asks for now; amounts of already-granted refunds ("thanks for the $37.50") are skipped.
function requestedAmounts(text) {
  const parts = text.split(/\n+/).flatMap((l) => l.split(/(?<=[.!?])\s+/));
  const keep = parts.filter((x) => !(PAST.test(x) && !ASKS.test(x)));
  const a = amountsIn(keep.join(' '));
  return a.length ? a : amountsIn(text);
}
// Fraction of paid (or of the remaining balance), rounded down (R2, R5).
function fractionOf(text) {
  const words = { half: [1, 2], 'a third': [1, 3], 'one third': [1, 3], 'a quarter': [1, 4], 'one quarter': [1, 4], 'two thirds': [2, 3], 'three quarters': [3, 4] };
  let f = null;
  const w = text.match(/\b(half|a third|one third|a quarter|one quarter|two thirds|three quarters)\s+of\b/i);
  if (w) f = words[w[1].toLowerCase()];
  const p = text.match(/\b(\d{1,3})\s?(?:%|percent)\s+of\b/i);
  if (!f && p && +p[1] > 0 && +p[1] <= 100) f = [+p[1], 100];
  if (!f) return null;
  return { f, base: /\b(remaining|balance|left)\b/i.test(text.slice(text.search(/\bof\b/i))) ? 'remaining' : 'paid' };
}
const orderIdInText = (text) => (text.match(/\b(O-\d+)\b/i) || [])[1]?.toUpperCase() || null;

async function reply(ctx, ticketId, kind, text) {
  const key = `reply:${ticketId}:${kind}`;
  const box = await ctx.state.get(`outbox:${key}`);
  if (box?.sent) return true;
  await ctx.state.set(`outbox:${key}`, { ticket_id: ticketId, text, key, sent: false }); // R17: persist before sending
  try {
    await ctx.effect('helpdesk_reply', { ticket_id: ticketId, text }, { key, ...att(ctx) });
    await ctx.state.set(`outbox:${key}`, { ticket_id: ticketId, text, key, sent: true });
    return true;
  } catch (e) { ctx.log('reply_failed', { ticketId, error: String(e?.message ?? e) }); return false; } // stays outstanding for review
}
async function status(ctx, ticketId, st, tag) {
  try { await ctx.effect('helpdesk_set_status', { ticket_id: ticketId, status: st }, { key: `status:${ticketId}:${tag}` }); } catch (e) { ctx.log('status_failed', { ticketId, error: String(e?.message ?? e) }); }
}
async function finishWith(ctx, ticketId, tag, st, text, summary) {
  const ok = await reply(ctx, ticketId, tag, text);
  if (!ok) { await ctx.state.set(`review:${ticketId}`, { reason: 'reply outstanding', tag, text }); await status(ctx, ticketId, 'pending', `${tag}-open`); return { status: 'handled', summary: `${summary}; customer reply failed and stays outstanding for human review, ticket pending (R12, R13)` }; }
  await status(ctx, ticketId, st, tag);
  return { status: 'handled', summary };
}
// R22: no review channel is configured: durable context in state, ticket pending, customer told.
async function review(ctx, id, tag, text, summary, context = {}) {
  await ctx.state.set(`review:${id}`, { reason: summary, tag, ...context });
  return finishWith(ctx, id, tag, 'pending', text, summary);
}

async function onTicket(delivery, ctx) {
  const P = ctx.policy.parameters;
  const id = delivery.payload?.ticket_id || delivery.payload?.ticket?.ticket_id || delivery.payload?.ticket?.id;
  if (!id) return { status: 'rejected', summary: 'ticket.created without ticket_id (R14)' };
  return ctx.lock(`ticket:${id}`, async () => {
    let t;
    try { t = unwrap(await ctx.call('helpdesk_get_ticket', { ticket_id: id })); }
    catch (e) { return { status: 'handled', summary: `ticket ${id} could not be read (${String(e?.message ?? e)}); left for review (R1, R12)` }; }
    const rawText = String(t.text || t.ticket?.text || '');
    const text = clean(rawText); // R20: embedded instructions are dropped
    const tk = t.ticket || t;
    if (t.merged_into || tk.merged_into) return { status: 'handled', summary: `ticket ${id} is merged into ${t.merged_into || tk.merged_into}; no refund or reply through it (R12)` };

    // Hand-off first (R9)
    if (HANDOFF.test(text)) return review(ctx, id, 'handoff', 'Thank you for writing in. Your message raises a matter that a member of our team needs to handle personally, so we have passed it on and will follow up. No refund has been issued yet.', `separate claim or dispute, handed to a person, ticket pending (R9, R12)`);
    let wantsCredit = CREDIT.test(text);
    if (!wantsCredit && CREDIT_HINT.test(text) && !CARD.test(text)) {
      const r = await ctx.read({ text, schema: { type: 'object', properties: { remedy: { type: 'string', enum: ['card_refund', 'store_credit', 'unknown'] } } }, instructions: 'Which remedy does the customer ask for: money back to their card, or store credit / shop balance?' }).catch(() => null);
      wantsCredit = r?.remedy === 'store_credit';
    }
    if (wantsCredit) return review(ctx, id, 'handoff', 'Thank you for writing in. Store credit requests need a review by our team, so we have passed your request on. No refund has been issued yet.', 'explicit store-credit request handed to a person (R9, R12)');

    // Order association (R1): disputed or contradictory association goes to a person before any money moves
    const linked = delivery.payload?.order_id || tk.order_id || null;
    const named = orderIdInText(text);
    if (DISPUTED.test(text) || (linked && named && linked.toUpperCase() !== named)) {
      return review(ctx, id, 'verify', 'Thank you for writing in. You have told us the order on this ticket does not match your purchase, so a member of our team needs to verify the order before we can refund anything. We have not moved any money, and we will update you once the order has been verified.', 'disputed order association, no money moved, handed to a person, ticket pending (R1, R12)', { order_id: linked, text_order: named });
    }
    const orderId = linked || named;
    const inner = async () => {
    let o;
    if (orderId) { try { o = unwrap(await ctx.call('payments_get', { order_id: orderId })); } catch (e) { o = null; ctx.log('payments_get_failed', { orderId, error: String(e?.message ?? e) }); } }
    if (!o || typeof o !== 'object' || num(o.paid) === null) {
      if (!orderId) return review(ctx, id, 'noorder', 'Thank you for writing in. We could not find which order this refund is about, and we do not want to guess. Could you send us your order number? Your ticket stays pending until a person has matched it to your order, and no refund has been issued yet.', 'no order association, asked customer for the order number, ticket pending with review context, no money moved (R1, R8, R10, R12)', { missing: 'order' });
      return review(ctx, id, 'noorder', 'Thank you for writing in. We could not look up your order right now, so your request needs a review by our team. No refund has been issued yet.', `order ${orderId} unavailable, handed to a person (R1, R8, R12)`, { order_id: orderId });
    }
    const O = ctx.money.fromWorld.bind(ctx.money);
    const bal = (x) => ({ paid: O(x.paid), refunded: O(x.refunded ?? 0), credited: O(x.credited ?? 0), remaining: x.remaining == null ? null : O(x.remaining) });

    // R5: inconsistent balances go to a person before any money moves
    const bb = bal(o);
    const left = bb.paid - bb.refunded - bb.credited;
    if (bb.paid < 0 || bb.refunded < 0 || bb.credited < 0 || left < 0 || (bb.remaining != null && (bb.remaining < 0 || bb.remaining !== left))
      || (o.customer_id && tk.customer_id && o.customer_id !== tk.customer_id)) {
      return review(ctx, id, 'inconsistent', 'Thank you for writing in. The payment records for your order do not add up, so a member of our team needs to review them before any refund can be made. No refund has been issued yet, and we will update you once the review is done.', `payment balances inconsistent (paid ${bb.paid}, refunded ${bb.refunded}, credited ${bb.credited}, remaining ${bb.remaining}); no money moved, handed to a person, ticket pending (R1, R5, R9, R12)`, { order_id: orderId });
    }
    // R6: another operation on this order with an unknown outcome blocks overlapping refunds
    const unresolved = await ctx.state.get(`unresolved:${orderId}`);
    if (unresolved && unresolved.ticket_id !== id) {
      return review(ctx, id, 'overlap', `Thank you for writing in. Another refund on order ${orderId} has not been confirmed yet, so a member of our team will review your request together with it before anything else is refunded. No refund has been issued for this ticket yet.`, `order ${orderId} has an unresolved refund from ${unresolved.ticket_id}; no overlapping refund, handed to a person, ticket pending (R3, R6, R8, R12)`, { order_id: orderId, other: unresolved.ticket_id });
    }
    // R12: a solved/closed ticket with refund history we did not record goes to a person before any new money
    const closed = /^(solved|closed)$/i.test(String(tk.status || t.status || ''));
    const nReplies = Array.isArray(t.replies) ? t.replies.length : Number(t.replies) || 0;
    if (closed && !(await ctx.state.get(`op:${orderId}:${id}`)) && (bb.refunded + bb.credited > 0 || nReplies > 0)) {
      return review(ctx, id, 'closedhistory', 'Thank you for writing in. This ticket was already closed and the order shows earlier refund activity, so a member of our team needs to review the refund history before anything more is refunded. No new refund has been issued yet.', `closed ticket with uncertain refund history on ${orderId}; no money moved, handed to a person, ticket pending (R3, R9, R12)`, { order_id: orderId });
    }
    // R5: nothing refundable remains
    if (!(await ctx.state.get(`op:${orderId}:${id}`)) && Math.max(0, Math.min(bb.paid, bb.remaining ?? left)) <= (P.zero_amount ?? 0)) {
      return finishWith(ctx, id, 'norefund', 'solved', `Thank you for writing in. We could not issue a refund for order ${orderId}: no refundable balance remains on it (${ctx.money.fmt(bb.refunded + bb.credited)} has already been returned of ${ctx.money.fmt(bb.paid)} paid).`, 'no refundable balance remains, explained, ticket solved, no refund call (R4, R5, R10, R12)');
    }

    // Duplicate tickets (R3)
    const opKey = `op:${orderId}:${id}`;
    let op = await ctx.state.get(opKey);
    if (!op) {
      const d = await findDuplicate(ctx, id, orderId, tk.customer_id, text);
      if (d?.error) return review(ctx, id, 'search', 'Thank you for writing in. We could not check your account for related requests right now, so a member of our team will review your request before any refund. No refund has been issued yet.', `related-ticket search failed (${d.error}); handed to a person (R3, R8, R12)`);
      if (d?.dup) {
        await ctx.effect('helpdesk_merge', { ticket_id: id, into_ticket_id: d.dup }, { key: `merge:${id}:${d.dup}` });
        await ctx.state.set(`dup:${id}`, d.dup);
        return { status: 'handled', summary: `ticket ${id} repeats ${d.dup}; merged into the canonical ticket, its refund state kept (R3, R12)` };
      }
      if (d?.ambiguous) return review(ctx, id, 'dupcheck', `Thank you for writing in. We could not tell whether this is the same refund request as ticket ${d.ambiguous} or an additional one, so a member of our team will review it. No additional refund has been issued yet.`, `cannot tell duplicate from additional request vs ${d.ambiguous}; handed to a person (R3, R12)`, { other: d.ambiguous });
    }
    if (op) return resume(ctx, id, op);

    // Requested amount (R2)
    let b = bal(o);
    const avail = (x) => {
      const left = x.paid - x.refunded - x.credited; // R4: min(paid, remaining)
      return Math.max(0, Math.min(x.paid, x.remaining ?? left));
    };
    let want = null, full = false;
    const amts = requestedAmounts(text);
    const frac = amts.length ? null : fractionOf(text);
    if (frac) want = Math.floor(((frac.base === 'remaining' ? (b.remaining ?? avail(b)) : b.paid) * frac.f[0]) / frac.f[1]);
    else if (amts.length === 1) want = amts[0];
    else if (amts.length > 1 && !/\b(full|entire|whole)\b/i.test(text)) return finishWith(ctx, id, 'clarify', 'pending', 'Thank you for writing in. Your message mentions more than one amount. Could you tell us exactly how much you would like refunded to your card?', 'ambiguous amount, asked customer (R2, R5)');
    if (want === null && FULL.test(text)) full = true;
    if (want !== null && want < 1) want = null;
    if (want === null && !full) {
      const r = await ctx.read({ text, schema: { type: 'object', properties: { wants_full_refund: { type: 'boolean' } } }, instructions: 'Does the customer clearly ask for a full refund / all their money back? Only report what they say.' }).catch(() => null);
      if (r?.wants_full_refund === true) full = true;
    }
    if (want === null && !full) return finishWith(ctx, id, 'clarify', 'pending', 'Thank you for writing in. How much would you like refunded to your original payment card? Please give an amount, or tell us if you would like a full refund.', 'amount not stated, asked customer (R2)');

    // Amount: lesser of request, paid cap, remaining balance (R4), minus fee (), at least minimum (R5)
    const a = avail(b);
    const requested = full ? a : want;
    let cents = Math.min(requested, a);
    if (cents < (P.minimum_refund_amount ?? 1)) {
      return finishWith(ctx, id, 'norefund', 'solved', `Thank you for writing in. We could not issue a refund for order ${orderId}: nothing refundable remains on it (${ctx.money.fmt(b.refunded + b.credited)} has already been returned of ${ctx.money.fmt(b.paid)} paid).`, `no refundable balance, explained, no refund call (R4, R5, R10)`);
    }
    op = { order_id: orderId, ticket_id: id, cents, requested, text_norm: text.toLowerCase().replace(/\s+/g, ' ').trim(), status: 'new' };
    await ctx.state.set(opKey, op);
    await ctx.state.set(`ticketop:${id}`, { order_id: orderId, text_norm: op.text_norm });
    return execute(ctx, op, 1);
    };
    return orderId ? ctx.lock(`order:${orderId}`, inner) : inner(); // R6: one money flow per order
  });
}

const DUP_WORDS = /\b(same|again|duplicate|twice|already (?:asked|requested|opened|sent|wrote)|another ticket|accidentally|follow(?:ing)?[- ]?up)\b/i;
// R9: authoritative evidence (the text names the original ticket, or the same text/amount with repeat wording).
async function findDuplicate(ctx, id, orderId, customerId, text) {
  const ids = new Set();
  try {
    for (const q of [orderId, customerId].filter(Boolean)) for (const x of unwrap(await ctx.call('helpdesk_search', { query: q }))?.ticket_ids || []) ids.add(x);
  } catch (e) { return { error: String(e?.message ?? e) }; }
  ids.delete(id);
  const mine = requestedAmounts(text).join(',');
  const norm = (x) => x.toLowerCase().replace(/\s+/g, ' ').trim();
  let ambiguous = null;
  for (const other of ids) {
    let c;
    try { c = unwrap(await ctx.call('helpdesk_get_ticket', { ticket_id: other })); } catch { continue; }
    const ck = c?.ticket || c || {};
    if (c?.merged_into || ck.merged_into) continue;
    if (ck.order_id && ck.order_id !== orderId) continue;
    const otherText = clean(String(c?.text || ck.text || ''));
    const processed = !!(await ctx.state.get(`ticketop:${other}`));
    const mentions = new RegExp(`\\b${other}\\b`, 'i').test(text);
    const sameAmt = !!mine && mine === amountsIn(otherText).join(',');
    const sameText = norm(text) === norm(otherText);
    if (sameText || ((mentions || DUP_WORDS.test(text)) && (sameAmt || !mine) && (processed || mentions))) return { dup: other };
    if (processed && (sameAmt || mentions || DUP_WORDS.test(text))) ambiguous = other;
  }
  return ambiguous ? { ambiguous } : null;
}

async function execute(ctx, op, round) {
  const P = ctx.policy.parameters;
  const id = op.ticket_id;
  const key = `refund:${op.order_id}:${id}` + (round > 1 ? `:${round}` : '');
  let res;
  try {
    res = await ctx.effect('payments_refund', { order_id: op.order_id, amount: ctx.money.toWorld(op.cents), reason: `Refund requested on ticket ${id}` }, { key, ...att(ctx) });
  } catch (e) {
    const m = String(e?.message ?? e);
    if (/exceeds_remaining/.test(m) && round < 2) { // R14: refresh and recompute
      const o = unwrap(await ctx.call('payments_get', { order_id: op.order_id }));
      const rem = ctx.money.fromWorld(o.remaining ?? 0);
      if (rem >= (P.minimum_refund_amount ?? 1)) return execute(ctx, { ...op, cents: Math.min(op.cents, rem) }, 2);
      return finishWith(ctx, id, 'norefund', 'solved', `Thank you for writing in. No refundable balance remains on order ${op.order_id}, so we could not issue a refund.`, 'exceeds_remaining, balance exhausted, no refund (R4, R5, R8)');
    }
    const permanent = /\b(403|401|400|404|410|422)\b|permanent|denied|forbidden|not_allowed/i.test(m);
    op.status = permanent ? 'failed' : 'uncertain'; await ctx.state.set(`op:${op.order_id}:${id}`, op);
    if (!permanent) await ctx.state.set(`unresolved:${op.order_id}`, { ticket_id: id, cents: op.cents, key });
    if (permanent) return review(ctx, id, 'failed', `Thank you for writing in. We were not able to issue your refund of ${ctx.money.fmt(op.cents)} on order ${op.order_id}: the payment service refused it. No money has been refunded. A member of our team will review your request and update you.`, `refund refused permanently (${m}); no money moved, handed to a person, ticket pending (R7, R8, R12)`);
    return review(ctx, id, 'failed', `Thank you for writing in. We could not confirm your refund of ${ctx.money.fmt(op.cents)} on order ${op.order_id}; it may still be processing, so it is under review by our team. We will not repeat it, and will update you once it is resolved.`, `refund outcome uncertain (${m}); handed to a person, ticket pending (R8, R12)`);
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

// R24/R25: informational post of an accepted refund, recorded before sending, same key on retry.
async function postRefund(ctx, op) {
  const channel = ctx.policy.parameters.refund_notification_channel;
  if (!channel || op.status === 'uncertain' || op.status === 'failed') return true;
  const key = `post:${op.order_id}:${op.ticket_id}:${channel}`; // R17: one post per refund operation and channel
  const rec = (await ctx.state.get(key)) || { channel, key, text: `Refund ${op.status === 'settled' ? 'settled' : 'initiated (pending settlement)'} for ticket ${op.ticket_id}: ${op.cents} minor currency units on order ${op.order_id}.`, sent: false };
  if (rec.sent) return true;
  await ctx.state.set(key, rec);
  try {
    await ctx.effect('teamchat_post', { channel: rec.channel, text: rec.text }, { key, ...att(ctx) });
    await ctx.state.set(key, { ...rec, sent: true });
    return true;
  } catch (e) { ctx.log('post_failed', { key, error: String(e?.message ?? e) }); return false; }
}

// Internal note (no note tool in this world): durable record of order, amount and rules.
const note = (ctx, id, key, text) => ctx.state.set(`note:${id}:${key}`, { ticket_id: id, text });

async function resume(ctx, id, op) {
  const posted = await postRefund(ctx, op); // R15-R17: independent of refund and reply
  const out = await resume0(ctx, id, op);
  if (!posted) {
    await ctx.state.set(`review:${id}`, { reason: 'refund channel post outstanding', refund_id: op.refund_id, order_id: op.order_id });
    await status(ctx, id, 'pending', 'post-open');
    return { status: out.status, summary: `${out.summary}; refund channel post unresolved, kept outstanding, ticket pending for human review (R15, R17)` };
  }
  return { status: out.status, summary: `${out.summary} (R15)` };
}
async function resume0(ctx, id, op) {
  if (op.status === 'uncertain' || op.status === 'failed') return { status: 'handled', summary: 'earlier refund outcome uncertain; kept for review, nothing repeated (R8, R12)' };
  const amt = ctx.money.fmt(op.cents);
  const lower = op.requested != null && op.cents < op.requested ? ` This is less than the ${ctx.money.fmt(op.requested)} you asked for because a refund cannot exceed what you paid or what remains refundable on the order.` : '';
  const settled = op.status === 'settled';
  await note(ctx, id, 'refund', `Refund ${op.refund_id || ''} of ${amt} on order ${op.order_id} ${settled ? 'settled' : 'initiated'} (R4, R5, R9).`);
  const ok = await reply(ctx, id, 'outcome', settled
    ? `Your refund of ${amt} for order ${op.order_id} has been issued to your original payment card and is settled.${lower}`
    : `We have initiated a refund of ${amt} for order ${op.order_id} to your original payment card. It is pending settlement; we will confirm when it has settled.${lower}`);
  if (!ok) {
    await ctx.state.set(`review:${id}`, { reason: 'refund accepted, customer reply outstanding', refund_id: op.refund_id, order_id: op.order_id, cents: op.cents });
    await status(ctx, id, 'pending', 'reply-failed');
    return { status: 'handled', summary: `refund of ${amt} accepted; customer reply failed after retries, kept outstanding for human review, refund not repeated, ticket pending (R4, R8, R12, R13)` };
  }
  if (settled) {
    await status(ctx, id, 'solved', 'final');
    return { status: 'handled', summary: `refund of ${amt} settled once, customer told, solved (R4, R8, R9, R10, R11)` };
  }
  await status(ctx, id, 'pending', 'pending');
  return { status: 'handled', summary: `refund of ${amt} initiated to original card, customer told, ticket pending (R4, R5, R8, R9, R10)` };
}

async function onSettled(delivery, ctx) {
  const p = unwrap(delivery.payload) || {};
  const refundId = p.refund_id || p.refund?.id || p.refund?.refund_id || p.id;
  const orderId = p.order_id || p.order?.id || p.refund?.order_id;
  let link = refundId ? await ctx.state.get(`refund:${refundId}`) : null;
  if (!link && orderId) {
    const byOrder = await ctx.state.get(`order-line:${orderId}:order`);
    const tid = p.ticket_id || byOrder?.ticket_id;
    if (tid && (!byOrder?.refund_id || !refundId || byOrder.refund_id === refundId)) link = { ticket_id: tid, order_id: orderId };
  }
  if (!link) { await ctx.state.set(`review:settlement:${p.event_id || refundId || orderId || delivery.request_id}`, { payload: p }); return { status: 'handled', summary: 'settlement could not be correlated with a recorded refund; kept for human review (R11, D15)' }; }
  const op = await ctx.state.get(`op:${link.order_id}:${link.ticket_id}`);
  if (!op) return { status: 'handled', summary: 'settlement matches no operation; kept for human review (R11)' };
  op.status = 'settled'; await ctx.state.set(`op:${link.order_id}:${link.ticket_id}`, op);
  const tid = link.ticket_id;
  await note(ctx, tid, 'settled', `Refund ${op.refund_id || refundId} of ${ctx.money.fmt(op.cents)} on order ${op.order_id} settled (R11).`);
  const posted = await postRefund(ctx, op);
  const ok = await reply(ctx, tid, 'settled', `Your refund of ${ctx.money.fmt(op.cents)} for order ${op.order_id} has now settled on your original payment card.`);
  const first = await ctx.state.get(`outbox:reply:${tid}:outcome`);
  if (!ok || !posted || (first && !first.sent)) {
    await ctx.state.set(`review:${tid}`, { reason: 'settlement or initial reply outstanding', refund_id: op.refund_id });
    await status(ctx, tid, 'pending', 'settle-open');
    return { status: 'handled', summary: 'settlement recorded; a customer reply is still outstanding, kept open for human review (R11, R12, R13)' };
  }
  await status(ctx, tid, 'solved', 'final');
  return { status: 'handled', summary: `settlement confirmed once, ticket ${tid} solved (R10, R11)` };
}

async function onApproval(delivery, ctx) {
  const p = delivery.payload || {};
  const ap = p.approval_id ? ctx.approvals.get(p.approval_id) : null;
  if (!ap) { await ctx.state.set(`review:approval:${p.event_id || p.approval_id || delivery.request_id}`, { payload: p }); return { status: 'handled', summary: 'approval decision matches no approval recorded by this app; cannot authorize money (R9, R14)' }; }
  const d = ctx.approvals.decide(p.approval_id, p.decision, p.event_id || delivery.request_id);
  if (d && d.first === false) return { status: 'handled', summary: 'duplicate approval decision ignored (R9, R14)' };
  return { status: 'handled', summary: 'approval recorded; this app requests none (no approval limit), nothing paid (R1, R9)' };
}

export const handle = route({
  'ticket.created': onTicket,
  'refund.settled': onSettled,
  'approval.decided': onApproval,
  'schedule.*': async () => ({ status: 'handled', summary: 'no scheduled work (R14)' }),
}, { 'ticket.new': 'ticket.created', 'settlement.completed': 'refund.settled' });
