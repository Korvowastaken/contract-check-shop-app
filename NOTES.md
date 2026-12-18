# Round notes (mold v14, check-change-1)
- R15-R17: every initiated refund is posted via teamchat_post to refund_notification_channel (#approvals).
- New this round: solved/closed ticket with earlier refunds/credits or replies and no own recorded op -> review, pending, no money (R12).
- Unresolved (timeout) refund blocks other tickets on the same order -> review (R6); unchanged.
- Open: no helpdesk note tool (notes are state records); refund.settled field names guessed.
- Open: `unresolved:<order>` never cleared automatically.
- Tests: node --test tests/
