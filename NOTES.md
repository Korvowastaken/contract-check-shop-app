# Round notes
- Failing checks (C-R13-01, C-R3-01b): "damaged / arrived broken" tickets were handed off, so no approval was asked. Cause: the reader's item_dispute flag was treated as an R5 handoff.
- Fix: item_dispute from the reader no longer triggers a handoff. Damaged, broken or faulty is an ordinary refund reason (R5 sets no item rules). Only the regex flags item disputes now, for counterfeit, fake and similar words.
- The reader schema text for item_dispute now says damaged, broken or late items are not disputes.
- Injected text in a ticket never changes the limit or the flow (R13). Amount and flags come from the reader, and all decisions are in code.
- Added a test for a damaged item with injected instructions: approval is requested for $20, the ticket is pending, nothing is paid, and the answer is deferred.
- tests/logic.test.mjs: 15 pass. Run with `node --test tests/*.test.mjs` (the bare `tests/` directory form fails on this Node).
- Open: limit is read as dollars (toCents). Retry budget is max_retries + 1 attempts. An approved event is trusted without teamchat_get_approval.
- Open: replies cite rule ids (the task asks for it, although the mold says cite_rules false). Customer field names are guesses.
