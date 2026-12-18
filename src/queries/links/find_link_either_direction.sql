-- A symmetric link is a duplicate if it exists in either direction.
select from_id, type, to_id from links where type = :type::text and from_id = :a::text and to_id = :b::text
union all
select from_id, type, to_id from links where type = :type::text and from_id = :b::text and to_id = :a::text
