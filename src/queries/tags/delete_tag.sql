-- Deletes the tag from every ticket on a board.
delete from tags
where board_id = :board_id::text and tag = :tag::text
