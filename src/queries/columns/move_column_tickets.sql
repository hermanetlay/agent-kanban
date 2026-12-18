-- Moves every ticket of a column to another, keeping ranks (removing a column, FR5b).
update tickets set column_id = :to_column::text
where board_id = :board_id::text and column_id = :from_column::text
