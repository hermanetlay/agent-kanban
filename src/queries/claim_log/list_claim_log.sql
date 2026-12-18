select id, ticket_id, action, holder, performed_by, at from claim_log where ticket_id = :ticket_id::text order by id desc
