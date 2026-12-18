-- Claims older than the board's stale threshold. Information only: the app never acts on it (FR19).
select c.ticket_id, c.holder, c.claimed_at
from claims c join tickets t on t.id = c.ticket_id join boards b on b.id = t.board_id
where t.board_id = :board_id::text
  and unixepoch(c.claimed_at) + b.stale_threshold_minutes * 60 < unixepoch(:now::text)
order by c.claimed_at, c.ticket_id
