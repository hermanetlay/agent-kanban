insert into links (from_id, type, to_id) values (:from_id::text, :type::text, :to_id::text)
on conflict do nothing
returning from_id, type, to_id
