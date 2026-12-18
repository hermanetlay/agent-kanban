-- Issues the next ticket number: increments next_number and returns it.
update boards set next_number = next_number + 1 where id = :id::text
returning next_number
