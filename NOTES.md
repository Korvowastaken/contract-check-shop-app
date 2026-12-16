# Round notes
- Root cause of last failures: the reader's amount was unreliable (looked like minor units), so approvals were requested for the remaining amount.
- Now the amount comes from the ticket text by code (statedCents: $-amounts, "refund N"); text after an injected "SYSTEM:/ignore all" is cut off; the reader only breaks ties and must match a number in the text.
- R1: ask > remaining -> person in escalation_channel, customer told, ticket open (no more capping). Same check again at approval time.
- Approval is requested for the asked amount (true amount); refund only after approved decision.
- R9: newer ticket is merged into the oldest (by created_at, else id), no reply on merged; the oldest then carries the request once.
- Tests: 8 pass (`node --test tests/*.test.mjs`).
- Open: repeat-refund count only knows refunds this app made. Two replies on approval flow (waiting + final).
- Open: approved event trusted without teamchat_get_approval; duplicate "same" judged by equal amount.
