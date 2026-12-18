select id, name, created, next_number, stale_threshold_minutes from boards where name = :name::text
