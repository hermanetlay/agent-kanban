-- A tag rename or merge bumps rev on every ticket it touches. tags is a JSON array of names.
update tickets set rev = rev + 1, updated = :now::text
where board_id = :board_id::text
  and id in (select ticket_id from tags where board_id = :board_id::text and tag in (select value from json_each(:tags::text)))
