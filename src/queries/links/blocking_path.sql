-- The cycle check. Walks blocking edges from start. Returns the path to target as
-- ,A,B,C, when target is reachable, and nothing otherwise. Adding the link target -> start
-- would close a cycle exactly when start reaches target. Needs the board for its types.
with recursive walk(id, path) as (
  select :start::text, ',' || :start::text || ','
  union all
  select l.to_id, walk.path || l.to_id || ','
  from walk
  join links l on l.from_id = walk.id
  join reltypes r on r.board_id = :board_id::text and r.id = l.type and r.blocking = 1
  where instr(walk.path, ',' || l.to_id || ',') = 0
)
select path from walk where id = :target::text limit 1
