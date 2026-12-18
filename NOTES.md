# Round notes (mold v9, order check-order-1)
- Root cause of last round's failures: customer-to-order check needed a customer id on payments_get, which the world never returns, so every ticket went to staff. Now R6: the order is the ticket's own order_id; a payload order that differs -> staff hand-off; order ids in free text are ignored.
- Amounts: "75 cents" / "a cent" / "1234 cents" are minor units (R7, no conversion question). "$"/dollars need minor_units_per_major_unit (null -> ask). Bare numbers after "refund" -> ask.
- Full-refund wording widened ("all my money back"). Injection text is cut before parsing; ctx.read only breaks ties.
- Payment result status settled/completed -> solved in the same delivery. Settlement payload with failure status -> ticket open, no success claim.
- Flow: accepted refund -> reply + pending; refund.settled (deduped by recorded op) -> reply + solved.
- Open: no helpdesk_note tool in this world, so internal notes are state records only (op:<ticket>, refundref:<id>).
- Open: settlement payload field names guessed (refund_id, order_id, amount); refund_eligibility_window unit unknown (null now).
- Tests: tests/logic.test.mjs (7 pass; run `node --test tests/logic.test.mjs`).
