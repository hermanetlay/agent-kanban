-- Changes a board's stale threshold (FR5, FR19; OQ-16, OQ-36).
update boards set stale_threshold_minutes = :minutes::integer where id = :id::text
