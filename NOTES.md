# Round notes (mold v14, check-change-1)
- R15-R17: every initiated refund is posted via teamchat_post to refund_notification_channel (#approvals), any amount.
- Post key `post:<order>:<ticket>:<channel>`; record persisted before sending; text has order, ticket, minor units, status.
- Post is retried on resume (re-sent ticket) and on refund.settled; failure keeps ticket pending, refund/reply untouched.
- Old refund_post_channel code replaced; the rest unchanged (R12: review cases pending).
- Open: no helpdesk note tool (notes are state records); refund.settled field names guessed.
- Open: `unresolved:<order>` never cleared automatically.
- Tests: node --test tests/logic.test.mjs
