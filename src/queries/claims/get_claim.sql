select c.ticket_id, c.holder, c.claimed_at,
       coalesce(unixepoch(c.claimed_at) + b.stale_threshold_minutes * 60 < unixepoch(:now::text), 0) as stale
from claims c join tickets t on t.id = c.ticket_id join boards b on b.id = t.board_id
where c.ticket_id = :ticket_id::text
