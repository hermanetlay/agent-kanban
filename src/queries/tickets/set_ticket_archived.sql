-- Archive or restore. rev does not change, and a claim is kept.
update tickets set archived = :archived::integer, updated = :now::text where id = :id::text
returning id, board_id, number, title, column_id, rank, archived, rev, created, updated
