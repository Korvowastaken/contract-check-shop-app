# Round notes
- No check results were given again; I reviewed the code against the mold and the edge-case list.
- Change: approval.decided now catches service failures (after retries) and posts to the team chat instead of throwing (R8).
- Kept: reply sent before the approval request, so a ticket_merged reply means no approval and no refund (R6).
- Kept: replies carry a "Rules: R.." line and the sign-off; refund keys are refund:<ticket_id>; approvals keyed by ticket and amount.
- Open: limit unit is dollars (toCents(5000) = $5000), as the kit guard does; the mold says "minor units".
- Open: retry budget is max_service_retries + 1 attempts (1 try + 3 retries).
- Open: ticket/order customer field names are guesses (customer_id, customer, email, customer_email).
- Open: approved decision while teamchat_get_approval says pending is deferred, nothing paid.
- Tests: run `node --test tests/logic.test.mjs` (14 pass); passing the directory `tests/` fails on this Node.
