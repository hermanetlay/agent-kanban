-- For tag_in_use: claimed tickets that carry the tag, whoever holds them.
select t.ticket_id, c.holder
from tags t join claims c on c.ticket_id = t.ticket_id
where t.board_id = :board_id::text and t.tag = :tag::text
order by t.ticket_id
