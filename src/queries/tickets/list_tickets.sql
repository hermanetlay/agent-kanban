-- A page of ticket summaries in board order: column position, rank, ID (FR22a).
-- Keyset paging, no OFFSET: pass the last row's column position, rank and ID as the cursor.
-- Never reads ticket_bodies (NFR3). Null filters are off.
-- claimed: 1 only claimed, 0 only unclaimed. stale: 1 only stale claims.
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
  and (:include_archived::integer = 1 or t.archived = 0)
  and (:column_id::nullable(text) is null or t.column_id = :column_id::nullable(text))
  and (:tag::nullable(text) is null
       or exists (select 1 from tags g where g.ticket_id = t.id and g.tag = :tag::nullable(text)))
  and (:claimed::nullable(integer) is null or (cl.ticket_id is not null) = (:claimed::nullable(integer) = 1))
  and (:stale::nullable(integer) is null
       or coalesce(unixepoch(cl.claimed_at) + b.stale_threshold_minutes * 60 < unixepoch(:now::text), 0) = :stale::nullable(integer))
  and (:linked_to::nullable(text) is null
       or exists (select 1 from links l
                  where (l.from_id = t.id and l.to_id = :linked_to::nullable(text))
                     or (l.to_id = t.id and l.from_id = :linked_to::nullable(text))))
  and (:cursor_id::nullable(text) is null
       or (c.position, t.rank, t.id) > (:cursor_position::nullable(integer), :cursor_rank::nullable(text), :cursor_id::nullable(text)))
order by c.position, t.rank, t.id
limit :limit::integer
