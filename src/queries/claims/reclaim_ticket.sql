-- The holder claims its own ticket again to restart the clock (FR20).
update claims set claimed_at = :now::text where ticket_id = :ticket_id::text and holder = :holder::text
returning ticket_id, holder, claimed_at
