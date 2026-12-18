-- The stock relationship types of a new board (FR14, RFC-0002 section 3): one row per pair.
-- links.type stores the row id; the inverse name is for display and input only.
insert into reltypes (board_id, id, name, inverse, blocking)
select :board_id::text, v.id, v.name, v.inverse, v.blocking
from (
  select 'depends-on' as id, 'depends on' as name, 'blocks' as inverse, 1 as blocking
  union all select 'relates-to', 'relates to', 'relates-to', 0
  union all select 'duplicates', 'duplicates', 'duplicated-by', 0
) as v
