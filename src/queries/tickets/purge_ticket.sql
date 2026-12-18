-- Deletes the ticket and, through the cascades, its body, tags, links and claim.
-- Run delete_ticket_claim_log first: the claim log has no foreign key.
delete from tickets where id = :id::text
