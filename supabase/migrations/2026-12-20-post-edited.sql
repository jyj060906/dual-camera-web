-- ───────────────────────── 게시물의 "편집됨" 표시 ─────────────────────────
-- 사진 점검 에이전트가 사진을 고쳤으면 true. 올린 뒤에는 작성자도 바꿀 수 없다(표시를 몰래 떼지 못하게).
-- 2026-12-17-post-visibility.sql 다음에 실행한다. 여러 번 실행해도 된다.
alter table public.posts add column if not exists edited boolean not null default false;

create or replace function public.posts_guard() returns trigger
language plpgsql as $$
begin
  if new.id <> old.id or new.author <> old.author or new.image_path <> old.image_path
     or new.caption <> old.caption
     or new.created_at <> old.created_at or new.taken_at is distinct from old.taken_at
     or new.edited is distinct from old.edited then
    raise exception 'only sort_order and visibility can be changed' using errcode = '42501';
  end if;
  return new;
end $$;
