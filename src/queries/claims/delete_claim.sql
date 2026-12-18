-- Force-release and auto-release: deletes the claim whoever holds it (FR21, FR23, FR5c).
delete from claims where ticket_id = :ticket_id::text
returning ticket_id, holder, claimed_at
