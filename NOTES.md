# Round notes (mold v12, check-change-1)
- Added R24/R25: after an accepted refund, post once to refund_post_channel (policy param) via teamchat_post, key post:<refund key>, recorded in state before sending, retried up to max_transient_attempts.
- Post failure never blocks refund or customer reply; it sets review:<ticket> and leaves the ticket open.
- No backfill of earlier refunds; refused/uncertain refunds are not posted.
- Test added: one post despite re-sent ticket and settlement.
- Open: post is made at acceptance only (not from a settlement that arrives without recorded acceptance).
- Open: no helpdesk_note tool, notes are state records (note:<ticket>:*); refund.settled field names guessed.
