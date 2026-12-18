# Round notes (mold v13, check-order-1)
- Adapted logic to v13 policy: cap = min(paid, remaining); minimum from minimum_refund_amount; no fee/percent cap.
- Removed reads of params that no longer exist (refund_fee_minor, refund_paid_cap_percent, max_transient_attempts); attempts budget only if the param exists.
- Rule ids in replies/summaries remapped to R1-R14 of v13.
- Unrecorded approval decisions are stored under review:approval:* (R9, R14).
- Post to team chat only if refund_post_channel param exists (absent in v13).
- Open: no helpdesk note tool, notes are state records (note:<ticket>:*); refund.settled field names guessed.
- Open: settlement without recorded refund goes to review state, ticket not touched.
- Tests: node --test tests/logic.test.mjs (all pass).
