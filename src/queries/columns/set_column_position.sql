update columns set position = :position::integer where board_id = :board_id::text and id = :id::text returning id, position
