-- 게시물 순서 바꾸기(순서 정리)를 앱에서 없애면서 쓰지 않게 된 함수를 지운다.
-- posts.sort_order 열과 새 게시물을 맨 앞에 두는 트리거는 그대로 둔다.
-- 여러 번 실행해도 안전하다.
drop function if exists public.reorder_my_posts(uuid[]);
