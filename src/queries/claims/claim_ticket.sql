-- Fails on the primary key when the ticket is already claimed: the atomic claim (FR18).
insert into claims (ticket_id, holder, claimed_at) values (:ticket_id::text, :holder::text, :now::text)
returning ticket_id, holder, claimed_at
