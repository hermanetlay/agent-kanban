-- Changes the title and bumps rev. When a title and a body change together, the core calls this
-- once and set_ticket_body without bump_ticket_rev, so rev goes up by exactly one (FR12).
update tickets set title = :title::text, rev = rev + 1, updated = :now::text
where id = :id::text
returning id, board_id, number, title, column_id, rank, archived, rev, created, updated
