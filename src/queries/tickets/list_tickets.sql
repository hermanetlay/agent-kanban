-- A page of ticket summaries in board order: column position, rank, ID (FR22a).
-- Keyset paging, no OFFSET: pass the last row's column position, rank and ID as the cursor.
-- The first page passes a start cursor below every row: position -1, rank '' and id ''.
-- That keeps one query shape, so SQLite seeks columns by position and tickets by (column, rank, ID).
-- Never reads ticket_bodies (NFR3). Null filters are off.
-- claimed: 1 only claimed, 0 only unclaimed. stale: 1 only stale claims.
-- archived: 1 only archived tickets, 0 only non-archived; the two never mix (OQ-55).
-- has_link / no_link: a JSON array of {type, side} (core-resolved from the type names), or null for no filter.
-- side is 'from' (links.from_id is the ticket), 'to' (links.to_id) or 'both' (symmetric type).
-- has_link: the ticket has a link for every entry. no_link: it has a link for none.
-- tags: a JSON array of tags, any of them matches. Null (or an empty list, which the core turns into null) is no filter.
select
  t.id, t.title, t.column_id, c.position as column_position, t.rank, t.archived, t.rev,
  (select json_group_array(g.tag) from (select tag from tags where ticket_id = t.id order by tag) as g) as tags,
  cl.holder as claim_holder,
  cl.claimed_at as claimed_at,
  coalesce(unixepoch(cl.claimed_at) + b.stale_threshold_minutes * 60 < unixepoch(:now::text), 0) as stale
from tickets t
join boards b on b.id = t.board_id
join columns c on c.board_id = t.board_id and c.id = t.column_id
left join claims cl on cl.ticket_id = t.id
where t.board_id = :board_id::text
  and t.archived = :archived::integer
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
  and c.position >= :cursor_position::integer
  and (t.rank, t.id) > (case when c.position = :cursor_position::integer then :cursor_rank::text else '' end,
                        case when c.position = :cursor_position::integer then :cursor_id::text else '' end)
order by c.position, t.rank, t.id
limit :limit::integer
