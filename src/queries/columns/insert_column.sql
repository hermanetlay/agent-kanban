insert into columns (board_id, id, name, position, auto_release)
values (:board_id::text, :id::text, :name::text, :position::integer, :auto_release::integer)
returning board_id, id, name, position, auto_release
