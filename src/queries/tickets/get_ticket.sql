select id, board_id, number, title, column_id, rank, archived, rev, created, updated from tickets where id = :id::text
