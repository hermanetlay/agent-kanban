-- Step 1 of making room for a column or closing a gap: moves every column at or after
-- from_position to a negative position (-(position + delta) - 1). Positions are unique per board,
-- and SQLite checks that row by row, so a column can't shift straight onto another's position.
update columns set position = -(position + :delta::integer) - 1
where board_id = :board_id::text and position >= :from_position::integer
