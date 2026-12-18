select tag, count(*) as tickets from tags where board_id = :board_id::text group by tag order by tag
