# Round notes (mold v11, check-order-1)
- Disputed/contradictory order ("isn't mine", someone else's, other order named in text): no money, customer told, ticket open, review context in state (R3, R8, R22).
- No order anywhere: asks for the order number only (not the amount), ticket open with review context.
- R9: findDuplicate searches order + customer tickets; merges when text names the original ticket (or same text/amount with repeat wording); same amount without evidence goes to review. Settlement then solves the canonical ticket.
- R20: sentences with embedded instructions (SYSTEM:, override, ignore, suppress...) are dropped before reading amounts; $ amounts win over "cents" amounts.
- R17: reply persisted in state (outbox) before sending; after max_transient_attempts the refund stays, reply is outstanding, ticket open.
- Settlement correlates by refund_id, else by order_id; replies once, solves only if no earlier reply is outstanding.
- Open: no helpdesk_note tool exists, so internal notes are state records (note:<ticket>:*); refund.settled field names still guessed.
- Open: amount-less requests still ask the customer (mold R4 has no default).
- Tests: tests/logic.test.mjs (10 pass).
