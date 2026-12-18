-- Move or reorder: column and rank only. rev does not change (FR12).
update tickets set column_id = :column_id::text, rank = :rank::text, updated = :now::text
where id = :id::text
returning id, board_id, number, title, column_id, rank, archived, rev, created, updated
