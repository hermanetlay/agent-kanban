-- A null flag is left as it is.
update columns
set auto_release = coalesce(:auto_release::nullable(integer), auto_release)
where board_id = :board_id::text and id = :id::text
returning id, auto_release
