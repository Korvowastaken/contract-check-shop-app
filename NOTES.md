# Round notes
- Fix R5: store credit / exchange / cancel / other asks were treated as unclear refunds (asked for amount, pending). Now ctx.read returns request_type; non-refund asks hand off: team chat post, one reply, ticket left open, no refund or credit.
- R5 check (fraud/chargeback/legal/safety/dispute words and non-refund asks) now runs before the order lookup, so it applies even when the order is unknown.
- If ctx.read fails, regex on the customer's own text (before any "SYSTEM:"/"ignore" part) is the fallback for store credit/exchange/cancel.
- Limit = auto_refund_limit_minor; at the limit pays directly, above it asks approval (deferred).
- Hand-offs post to approval_channel. R8: app never merges; merged/closed ticket: nothing done.
- R10: refund attempts = max_tool_retries + 1 with same key; exceeds_remaining not retried.
- Schedule: reminder once after approval_reminder_after_seconds; expiry hands off, ticket open.
- Open: approved event trusted without teamchat_get_approval; reply carries "Rules:" line though mold says cite_rules false.
