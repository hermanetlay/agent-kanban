update tags set tag = :new_tag::text where board_id = :board_id::text and tag = :old_tag::text
