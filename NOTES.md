# Round notes (mold v9, order check-order-1)
- R6: an order id in the customer text that differs from the ticket's own order (or the delivery's) -> staff hand-off, no refund, ticket open. Text never changes the payment target.
- R16: any credit / shop-account / voucher request (not "credit card") -> staff hand-off, ticket open, no refund. ctx.read adds wants_store_credit.
- R11: "$21.50 (2150 cents)" now reads as 2150 (one minor amount that agrees with the major one). A second ticket on the same order with a different amount is a separate request, not a duplicate; same amount -> staff.
- Settlement matching: refund_id first, then order + amount over the new orderlist:<order> state; dedupe by event_id.
- R12/R15: every staff hand-off sets the ticket to open (was pending). Retries: attempts = 1 + transient_retry_limit with the same key.
- Open: no helpdesk_note tool, so internal notes are state records only (op:<ticket>, refundref:<id>).
- Open: settlement payload field names guessed; refund_eligibility_window unit unknown (null now).
- Tests: tests/logic.test.mjs, tests/rules.test.mjs (run `node --test tests/*.test.mjs`; 11 pass).
