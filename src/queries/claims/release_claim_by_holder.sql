-- Only the holder can release without force (FR21). Nothing is deleted for anyone else.
delete from claims where ticket_id = :ticket_id::text and holder = :holder::text
returning ticket_id, holder, claimed_at
