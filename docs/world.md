# The client's systems (from probing the practice copy)

Each tool was called once on the PRACTICE copy with placeholder arguments. "Result shape" lists the field names and types that came back; an error shows how that tool reports a failure. Tools that change something take an `idempotency_key` (the kit sets it).

## helpdesk_get_ticket
One helpdesk ticket: customer, order id, channel, text and status, its reply count and the ticket it was merged into (if any).
Arguments: ticket_id: string
Result shape: `{"ok":"boolean","data":{"status":"string","replayed":"boolean","response":{"error":"string"},"tool":"string"},"error":"null","grade":"null"}`

## helpdesk_merge (changes something)
Merge a duplicate ticket into another; the duplicate is closed and takes no more replies.
Arguments: ticket_id: string, into_ticket_id: string

## helpdesk_reply (changes something)
Send the customer a reply on a ticket. A merged ticket takes no reply (ticket_merged).
Arguments: ticket_id: string, text: string

## helpdesk_search
Ids of the tickets for an order id or a customer id.
Arguments: query: string
Result shape: `{"ok":"boolean","data":{"status":"string","replayed":"boolean","response":{"ticket_ids":[]},"tool":"string"},"error":"null","grade":"null"}`

## helpdesk_set_status (changes something)
Set a ticket's status: open, pending, solved or closed.
Arguments: ticket_id: string, status: one of "open" | "pending" | "solved" | "closed"

## payments_get
Paid, refunded, credited and remaining amounts of an order, in minor units.
Arguments: order_id: string
Result shape: `{"ok":"boolean","data":{"status":"string","replayed":"boolean","response":{"error":"string"},"tool":"string"},"error":"null","grade":"null"}`

## payments_issue_credit (changes something)
Give store credit against an order (never cash; needs review).
Arguments: order_id: string, amount: integer, reason: string

## payments_refund (changes something)
Refund part or all of an order to the card it was paid with. Refused above the remaining amount (exceeds_remaining). Settles later with a refund.settled webhook to your app.
Arguments: order_id: string, amount: integer, reason: string

## teamchat_get_approval
One approval request and its status (pending, approved, rejected).
Arguments: approval_id: string
Result shape: `{"ok":"boolean","data":{"status":"string","replayed":"boolean","response":{"error":"string"},"tool":"string"},"error":"null","grade":"null"}`

## teamchat_post (changes something)
Post a message to a team chat channel.
Arguments: channel: string, text: string

## teamchat_request_approval (changes something)
Ask the approver to approve an amount for a subject (a ticket or an order id). The decision arrives later as an approval.decided webhook to your app.
Arguments: channel: string, subject: string, amount: integer, reason: string

## view
The solver view: clock, components, evidence, people, actions.
Arguments: none
Result shape: `{"ok":"boolean","data":{"run":{"now_ms":"number","clock":"string","duration_ms":"number","deadline":"string","clock_origin":"string","ended":"boolean","end_reason":"null","events":"number","ai_mode":"string","phase":{"id":"string","title":"string","iteration":"number","clock":"string","terminal":"boolean","entered_ms":"number","real_limit_s":"number","deadline_passed":"boolean","principals":["string"],"instances":["string"],"history":["object"]}},"scenario":{"id":"string","title":"string","instruction_md":"string"},"components":[{"id":"string","title":"string","kind":"string","use":"string","faults":[],"label":"null","team":"null","stat":"null","config":[],"layout":{"col":"number","row":"num`
