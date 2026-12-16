-- ───────────────────────── 게시 뒤 공개 범위 바꾸기 ─────────────────────────
-- 올린 게시물의 공개 범위를 작성자가 바꿀 수 있게 한다. 사진·메모·촬영 시각·작성자는 여전히 바꿀 수 없다.
-- 누가 고칠 수 있는지는 기존 update 정책(본인 게시물만)이 정한다. 2026-12-16-post-taken-at.sql 다음에 실행한다.
create or replace function public.posts_guard() returns trigger
language plpgsql as $$
begin
  if new.id <> old.id or new.author <> old.author or new.image_path <> old.image_path
     or new.caption <> old.caption
     or new.created_at <> old.created_at or new.taken_at is distinct from old.taken_at then
    raise exception 'only sort_order and visibility can be changed' using errcode = '42501';
  end if;
  return new;
end $$;
