# Round notes (mold v6, change order check-change-1)
- Added R12: after payments_refund succeeds, one teamchat_post to refund_post_channel (approvals) with ticket id, order id, refunded and remaining amount. No customer text (D11).
- Key refund_post:<ticket>, budget max_tool_retries+1 attempts; if it still fails, the refund is not repeated and a hand-off goes to approval_channel. The customer reply and solved status still follow.
- Only refunds issued after this version are posted (D12). Refunds from before are not backfilled.
- Re-sent tickets already refunded do not re-post; a failed post is handed to a person rather than retried later (D10).
- Tests: tests/refund-post.test.mjs (4 tests, R12 boundaries and failure); the 10 earlier tests still pass (14 total).
- Open: approval.decided is trusted without teamchat_get_approval.
- Open: the reply carries a "Rules:" line although the mold says cite_rules false.
- Open: refund_post_channel "approvals" is the placeholder from the request; Sam to confirm.
- Open: refund_window_days still null and not enforced; approval limit still 0 (every refund needs approval).
