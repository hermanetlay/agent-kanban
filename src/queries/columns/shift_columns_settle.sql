-- Step 2: brings the parked columns back to their final positions: -position - 1.
update columns set position = -position - 1
where board_id = :board_id::text and position < 0
