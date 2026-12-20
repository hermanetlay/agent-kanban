-- Archiving a ticket removes every link at either end (decided 2026-12-20).
delete from links where from_id = :ticket_id::text or to_id = :ticket_id::text
