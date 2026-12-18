update columns set name = :name::text where board_id = :board_id::text and id = :id::text returning id, name
