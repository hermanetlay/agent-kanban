insert into reltypes (board_id, id, name, inverse)
values (:board_id::text, :id::text, :name::text, :inverse::text)
returning board_id, id, name, inverse
