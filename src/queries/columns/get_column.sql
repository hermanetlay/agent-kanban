select board_id, id, name, position, done, auto_release from columns where board_id = :board_id::text and id = :id::text
