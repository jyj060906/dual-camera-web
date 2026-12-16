-- ───────────────────────── 반쪽 사진의 배치 ─────────────────────────
-- 'side' = 좌우(먼저 보낸 컷이 왼쪽), 'stack' = 위아래(먼저 보낸 컷이 위). 2026-12-16-half-shots.sql을 먼저 실행해야 한다.
-- 배치 정보가 없는 예전 항목은 좌우다. 여러 번 실행해도 안전하다.
alter table public.half_shots add column if not exists layout text not null default 'side' check (layout in ('side', 'stack'));

-- 첫 반쪽을 보낼 때 배치를 함께 저장한다. 예전 앱이 쓰는 half_send는 그대로 둔다(같은 이름으로 덮어쓰지 않는다).
-- 다시 보내도 처음 저장한 배치를 유지한다.
create or replace function public.half_send_layout(sid uuid, friend uuid, path text, shot_layout text) returns uuid
language plpgsql security definer set search_path = public as $$
declare existed boolean;
begin
  existed := exists (select 1 from public.half_shots where id = sid);
  perform public.half_send(sid, friend, path);
  if not existed then
    update public.half_shots set layout = case when shot_layout = 'stack' then 'stack' else 'side' end
      where id = sid and sender = auth.uid();
  end if;
  return sid;
end $$;
revoke all on function public.half_send_layout(uuid, uuid, text, text) from public, anon;
grant execute on function public.half_send_layout(uuid, uuid, text, text) to authenticated;
