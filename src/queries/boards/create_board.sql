-- A new board. The ID comes from the board_id_prefix lookup (FR3a).
insert into boards (id, name, created)
values (:id::text, :name::text, :created::text)
returning id, name, created, next_number, stale_threshold_minutes
