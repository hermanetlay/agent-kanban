-- Deletes the merged tags, never the target.
delete from tags
where board_id = :board_id::text and tag in (select value from json_each(:tags::text)) and tag != :into::text
