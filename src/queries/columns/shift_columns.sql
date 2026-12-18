-- Makes room for a column: moves every column at or after from_position by delta.
update columns set position = position + :delta::integer
where board_id = :board_id::text and position >= :from_position::integer
