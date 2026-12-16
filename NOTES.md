# Round notes
- Failing check F-C-R8-01: a second open ticket (T-101) for the same order and request was never handed off; only already-handled tickets were detected through app state.
- Fix (app/logic.mjs, onTicket): after helpdesk_search on the order, each other ticket is read. If it is not merged, status is open, order matches and ctx.read says it asks a refund, it is a duplicate.
- The ticket being processed gets the one approval and one refund. Each duplicate gets a teamchat_post handoff in approval_channel, a pending reply (R6) and state stage 'duplicate'. Key: handoff:<id>:duplicate-request. No merge.
- If the other ticket already has state awaiting or refunded, the current ticket is handed off as the duplicate.
- A later delivery of a 'duplicate' ticket returns handled with no refund.
- Test added: tests/logic.test.mjs, 16 pass. Run with `node --test tests/*.test.mjs`.
- Open: limit is read as dollars (toCents). Retry budget is max_retries + 1 attempts. An approved event is trusted without teamchat_get_approval.
- Open: replies cite rule ids (the task asks; the mold says cite_rules false). "Same request" is judged only by asks_refund on the same order, not by amount.
