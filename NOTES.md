# Round notes (mold v10, change check-change-1)
- Team chat post (R19-R21) to refund_notification_channel in finish(), key notify:<order>:<ticket>, op.notified tracked separately.
- Fix: kit attempt budget is per key across deliveries, so a later settlement could never retry a failed post. Now each recovery round (first post, then next delivery) raises the budget by 1+transient_retry_limit; max 2 rounds, same key and text.
- Failed post leaves a staff hand-off record; refund and customer reply unaffected.
- C-R12-02 (refund 503 twice): code already hands off with ticket open and no team post; cause of the check failure not found.
- Open: uncertain-outcome refunds are not recovered/posted on a later settlement (R20/D29).
- Open: refund.settled field names guessed; no helpdesk_note tool.
