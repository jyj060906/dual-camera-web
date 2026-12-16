-- ───────────────────────── 게시물의 촬영 시각 ─────────────────────────
-- 달력은 게시한 날이 아니라 사진을 찍은 날로 모은다. 값이 없는 예전 게시물은 앱이 저장일(created_at)로 대신한다.
-- 여러 번 실행해도 안전하다.
alter table public.posts add column if not exists taken_at timestamptz;

-- 촬영 시각도 올린 뒤에는 바꿀 수 없다(바꿀 수 있는 것은 순서뿐).
create or replace function public.posts_guard() returns trigger
language plpgsql as $$
begin
  if new.id <> old.id or new.author <> old.author or new.image_path <> old.image_path
     or new.caption <> old.caption or new.visibility <> old.visibility
     or new.created_at <> old.created_at or new.taken_at is distinct from old.taken_at then
    raise exception 'only sort_order can be changed' using errcode = '42501';
  end if;
  return new;
end $$;
