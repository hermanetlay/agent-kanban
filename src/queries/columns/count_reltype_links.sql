select count(*) as links from links l join tickets t on t.id = l.from_id
where t.board_id = :board_id::text and l.type = :type::text
