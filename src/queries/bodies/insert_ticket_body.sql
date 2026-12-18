insert into ticket_bodies (ticket_id, body) values (:ticket_id::text, :body::text) returning ticket_id, body
