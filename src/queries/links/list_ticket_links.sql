-- Both directions of a ticket's links. direction is out for from_id = the ticket, in for to_id.
select 'out' as direction, type, to_id as other_id from links where from_id = :id::text
union all
select 'in' as direction, type, from_id as other_id from links where to_id = :id::text
order by direction, type, other_id
