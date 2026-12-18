delete from claim_log where ticket_id in (select id from tickets where board_id = :board_id::text)
