-- A page of archived tickets by ticket number. They have no place on the board, so their columns
-- and ranks play no part in the order; the number only keeps the pages stable.
-- Keyset paging, no OFFSET: after is the last number shown, or 0 for the first page.
-- The filters mean the same as in list_tickets.
select
  t.id, t.title, t.column_id, t.number, t.rank, t.rev,
  (select json_group_array(g.tag) from (select tag from tags where ticket_id = t.id order by tag) as g) as tags,
  cl.holder as claim_holder,
  coalesce(unixepoch(cl.claimed_at) + b.stale_threshold_minutes * 60 < unixepoch(:now::text), 0) as stale
from tickets t
join boards b on b.id = t.board_id
left join claims cl on cl.ticket_id = t.id
where t.board_id = :board_id::text
  and t.archived = 1
  and (:column_id::nullable(text) is null or t.column_id = :column_id::nullable(text))
  and (:tags::nullable(text) is null
       or exists (select 1 from tags g, json_each(:tags::nullable(text)) j
                  where g.ticket_id = t.id and g.tag = j.value))
  and (:has_link::nullable(text) is null
       or not exists (
         select 1 from json_each(:has_link::nullable(text)) j
         where not (
           (json_extract(j.value, '$.side') in ('from', 'both')
            and exists (select 1 from links l where l.from_id = t.id and l.type = json_extract(j.value, '$.type')))
           or (json_extract(j.value, '$.side') in ('to', 'both')
               and exists (select 1 from links l where l.to_id = t.id and l.type = json_extract(j.value, '$.type'))))))
  and (:no_link::nullable(text) is null
       or not exists (
         select 1 from json_each(:no_link::nullable(text)) j
         where (json_extract(j.value, '$.side') in ('from', 'both')
                and exists (select 1 from links l where l.from_id = t.id and l.type = json_extract(j.value, '$.type')))
            or (json_extract(j.value, '$.side') in ('to', 'both')
                and exists (select 1 from links l where l.to_id = t.id and l.type = json_extract(j.value, '$.type')))))
  and (:claimed::nullable(integer) is null or (cl.ticket_id is not null) = (:claimed::nullable(integer) = 1))
  and (:stale::nullable(integer) is null
       or coalesce(unixepoch(cl.claimed_at) + b.stale_threshold_minutes * 60 < unixepoch(:now::text), 0) = :stale::nullable(integer))
  and t.number > :after::integer
order by t.number
limit :limit::integer
