-- The first ticket by column position, then rank (FR22): not archived, not in a done column,
-- unclaimed, with at least one of the tags when tags (a JSON array) is given, and with no
-- blocking link to a ticket outside a done column.
select t.id, t.title, t.column_id, t.rank, t.rev
from tickets t
join columns c on c.board_id = t.board_id and c.id = t.column_id
where t.board_id = :board_id::text
  and t.archived = 0
  and c.done = 0
  and not exists (select 1 from claims cl where cl.ticket_id = t.id)
  and (:tags::nullable(text) is null
       or exists (select 1 from tags g where g.ticket_id = t.id and g.tag in (select value from json_each(:tags::nullable(text)))))
  and not exists (
    select 1 from links l
    join reltypes r on r.board_id = t.board_id and r.id = l.type and r.blocking = 1
    join tickets b on b.id = l.to_id
    join columns bc on bc.board_id = b.board_id and bc.id = b.column_id
    where l.from_id = t.id and bc.done = 0)
order by c.position, t.rank, t.id
limit 1
