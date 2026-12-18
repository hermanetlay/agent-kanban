-- For tag_in_use: claimed tickets that carry any of the tags (a JSON array), whoever holds them.
select distinct t.ticket_id, c.holder
from tags t join claims c on c.ticket_id = t.ticket_id
where t.board_id = :board_id::text and t.tag in (select value from json_each(:tags::text))
order by t.ticket_id
