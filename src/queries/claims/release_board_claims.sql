-- Releases every claim on a board in one statement (FR23).
delete from claims where ticket_id in (select id from tickets where board_id = :board_id::text)
returning ticket_id, holder, claimed_at
