select exists (select 1 from tags where board_id = :board_id::text and tag = :tag::text) as present
