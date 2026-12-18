-- Board IDs that already use these initials, for example LPF1 and LPF2. The core picks the
-- lowest free number (FR3a).
select id from boards where id glob :prefix::text || '[0-9]*'
