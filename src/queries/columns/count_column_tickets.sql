select count(*) as tickets from tickets where board_id = :board_id::text and column_id = :column_id::text
