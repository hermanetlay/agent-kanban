select id, name, created, next_number, stale_threshold_minutes from boards where id = :id::text
