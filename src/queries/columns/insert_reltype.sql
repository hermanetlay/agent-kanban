insert into reltypes (board_id, id, name, inverse, blocking)
values (:board_id::text, :id::text, :name::text, :inverse::text, :blocking::integer)
returning board_id, id, name, inverse, blocking
