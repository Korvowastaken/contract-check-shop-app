# Round notes (mold v9, order check-order-1)
- Adapted logic.mjs to v9 params: minimum_refund_amount, amount_paid/remaining cap percents (floor), transient_retry_limit (attempts = 1 + limit), refund_eligibility_window (null = none).
- Dropped v7 fee/no_refund_amount/credit handoff; remaining from payments_get already counts credits.
- R16: store-credit wording in text -> staff hand-off record, no refund.
- R15: after accepted refund reply + status pending; refund.settled sends update + solved (once, keyed).
- Summaries cite v9 rule ids (R2, R4, R9, R10, R13-R17).
- Open: no helpdesk_note tool exists in this world, so internal notes are state records only.
- Open: settlement payload fields and order-owner field names are guesses; refund_eligibility_window unit/format unknown.
- Tests: tests/logic.test.mjs (6 pass; run the file directly).
