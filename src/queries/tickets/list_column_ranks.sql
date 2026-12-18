-- Ranks of a column in order, for placing a ticket between two others.
select id, rank from tickets
where board_id = :board_id::text and column_id = :column_id::text and archived = 0
order by rank, id
