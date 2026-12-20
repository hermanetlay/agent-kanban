-- Every ticket in a column, archived included, in board order, for moving a column's tickets (FR5b).
select id, rank, updated, archived from tickets
where board_id = :board_id::text and column_id = :column_id::text
order by rank, id
