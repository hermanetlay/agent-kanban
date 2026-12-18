-- Gives every ticket that carries one of the tags the target tag as well.
insert into tags (board_id, ticket_id, tag)
select :board_id::text, ticket_id, :into::text from tags
where board_id = :board_id::text and tag in (select value from json_each(:tags::text)) and tag != :into::text
on conflict do nothing
