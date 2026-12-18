-- The stock columns of a new board (FR5a). Only Done is flagged: done and auto_release.
-- A global config that changes the defaults goes through insert_column instead.
insert into columns (board_id, id, name, position, done, auto_release)
select :board_id::text, v.id, v.name, v.position, v.done, v.auto_release
from (
  select 'backlog' as id, 'Backlog' as name, 0 as position, 0 as done, 0 as auto_release
  union all select 'todo', 'Todo', 1, 0, 0
  union all select 'in-progress', 'In Progress', 2, 0, 0
  union all select 'review', 'Review', 3, 0, 0
  union all select 'done', 'Done', 4, 1, 1
) as v
