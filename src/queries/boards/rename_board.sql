-- The ID never changes on rename (FR3a).
update boards set name = :name::text where id = :id::text
returning id, name
