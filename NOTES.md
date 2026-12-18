# Round notes (mold v10, change check-change-1)
- Change: every accepted refund is also posted via teamchat_post to refund_notification_channel (#approvals), R19-R21.
- Post happens in finish() right after acceptance, before the customer reply; key notify:<order>:<ticket>; op.notified tracks it separately.
- Retries: attempts = 1 + transient_retry_limit with the same key; on failure a staff hand-off record is kept, refund/reply unaffected.
- Re-sent tickets and settlement events resume an unfinished post (finish() is rerun) and never repeat a done one.
- Message has order, ticket, amount (cents) and status; no customer personal data.
- Everything else unchanged. Tests: node --test tests/*.test.mjs (17 pass; notify.test.mjs is new).
- Open: uncertain-outcome refunds (status unresolved) are not recovered/posted on a later settlement (R20/D29).
- Open: refund.settled field names guessed; no helpdesk_note tool, notes are state records.
