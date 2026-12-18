-- For a body or tag change that leaves the title alone. Not for moves, links, claims or archive.
update tickets set rev = rev + 1, updated = :now::text where id = :id::text
returning id, board_id, number, title, column_id, rank, archived, rev, created, updated
