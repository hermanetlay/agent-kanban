-- The stock relationship type of a new board (FR14, RFC-0002 section 3): blocks / is-blocked-by (decided 2026-12-20).
-- links.type stores the row id; the inverse name is for display and input only.
insert into reltypes (board_id, id, name, inverse)
values (:board_id::text, 'blocks', 'blocks', 'is-blocked-by')
