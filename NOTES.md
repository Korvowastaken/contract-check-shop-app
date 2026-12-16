# Round notes
- Change (mold v3, R14): every issued refund (direct R3 or after approval R4) is posted once via teamchat_post in refund_log_channel (key refund-log:<ticket>).
- Post has ticket, order, refunded amount, asked amount if capped, direct/approval, remaining. No customer text.
- Failed post (after max_retries+1 attempts) -> note in approval_channel; never blocks refund, reply or status.
- No post for approval requests, rejections, handoffs. No back-fill.
- Approval meta now stores `asked` so the approved path can show the cap.
- Tests: 18 pass (`node --test tests/*.test.mjs`); 2 new for R14.
- Open: no real backoff wait between retries (kit retries). Limit read as dollars (toCents).
- Open: replies cite rule ids (task asks; mold says cite_rules false). Approved event trusted without teamchat_get_approval.
- Open: same request judged only by asks_refund on same order, not by amount.
