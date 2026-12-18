-- Replaces the description. Does not bump rev itself: SQLite cannot update two tables in one
-- statement, so the core pairs it with update_ticket_title or bump_ticket_rev, once.
update ticket_bodies set body = :body::text where ticket_id = :ticket_id::text
returning ticket_id, body
