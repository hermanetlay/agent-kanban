select board_id, id, name, inverse from reltypes where board_id = :board_id::text order by id
