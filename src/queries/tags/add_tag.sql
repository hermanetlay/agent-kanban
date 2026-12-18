insert into tags (board_id, ticket_id, tag) values (:board_id::text, :ticket_id::text, :tag::text)
on conflict do nothing
