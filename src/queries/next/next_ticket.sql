-- The first ticket by rank in one column (FR22, decided 2026-12-20): not archived, unclaimed,
-- with at least one of the tags when tags (a JSON array) is given, and with no blocking link to
-- a ticket that is not archived. A purged blocker takes its links with it.
select t.id, t.title, t.column_id, t.rank, t.rev
from tickets t
where t.board_id = :board_id::text
  and t.column_id = :column_id::text
  and t.archived = 0
  and not exists (select 1 from claims cl where cl.ticket_id = t.id)
  and (:tags::nullable(text) is null
       or exists (select 1 from tags g where g.ticket_id = t.id and g.tag in (select value from json_each(:tags::nullable(text)))))
  and not exists (
    select 1 from links l
    join reltypes r on r.board_id = t.board_id and r.id = l.type and r.blocking = 1
    join tickets b on b.id = l.to_id
    where l.from_id = t.id and b.archived = 0)
order by t.rank, t.id
limit 1
