-- Increments the per-initials board ID counter and returns the new number (FR3a).
-- The row is never deleted, so board IDs are never reused.
insert into board_id_counters (prefix, last_number)
values (:prefix::text, 1)
on conflict(prefix) do update set last_number = last_number + 1
returning last_number
