-- Cascades to columns, relationship types, tickets and everything under them.
-- Run delete_board_claim_log first: the claim log has no foreign key.
delete from boards where id = :id::text
