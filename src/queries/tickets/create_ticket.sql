insert into tickets (id, board_id, number, title, column_id, rank, created, updated)
values (:id::text, :board_id::text, :number::integer, :title::text, :column_id::text, :rank::text, :now::text, :now::text)
returning id, board_id, number, title, column_id, rank, archived, rev, created, updated
