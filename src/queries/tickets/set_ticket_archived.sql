-- Archive or restore. Archiving sets rank to -1 (OQ-55); rev does not change, and a claim is kept.
update tickets set archived = :archived::integer, rank = case when :archived::integer = 1 then '-1' else rank end, updated = :now::text where id = :id::text
returning id, board_id, number, title, column_id, rank, archived, rev, created, updated
