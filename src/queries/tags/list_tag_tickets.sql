-- Every ticket on a board with the tag, archived ones included, in board order.
select t.id
from tags g
join tickets t on t.id = g.ticket_id
join columns c on c.board_id = t.board_id and c.id = t.column_id
where g.board_id = :board_id::text and g.tag = :tag::text
order by c.position, t.rank, t.id
