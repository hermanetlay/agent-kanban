select board_id, id, name, inverse, blocking from reltypes where board_id = :board_id::text order by id
