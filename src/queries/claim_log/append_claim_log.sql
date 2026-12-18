insert into claim_log (ticket_id, action, holder, performed_by, at)
values (:ticket_id::text, :action::text, :holder::text, :performed_by::text, :at::text)
returning id
