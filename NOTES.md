# Round notes (mold v11, check-order-1)
- Fixed R9: amounts of refunds already granted ("thanks for the $37.50") are skipped; the new "another $12.45" request is paid against the remaining balance (requestedAmounts).
- Fixed R13/R22: store-credit wording widened (shop balance/account, spend next time); ctx.read remedy check when hints but no card words. Review: customer told, ticket open, state review:<ticket>.
- Fixed R1/R4: "half/a third/N% of what I paid" (or of the remaining) is computed in cents, rounded down, no question.
- Kept: disputed/no-order review (R3, R8, R22), duplicate merge (R9), R20 sentence filter, R17 outbox, settlement correlation by refund_id then order_id.
- Open: no helpdesk_note tool, internal notes are state records (note:<ticket>:*).
- Open: refund.settled field names guessed (refund_id, order_id); amount-less requests still ask the customer (R4).
- Tests: tests/logic.test.mjs (13 pass).
