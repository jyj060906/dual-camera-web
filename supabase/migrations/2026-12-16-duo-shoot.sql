-- ───────────────────────── 친구와 같이 찍기 ─────────────────────────
-- 친구 두 사람이 각자 휴대폰 전면 카메라로 한 장씩 찍어 좌우 50:50으로 합친다. 초대한 사람이 왼쪽, 초대받은 사람이 오른쪽이다. 2026-12-16-photo-messages.sql을 먼저 실행해야 한다.
-- 촬영 상태는 아래 함수로만 바꿀 수 있다(테이블에 직접 쓰는 정책이 없다). 읽기는 참여한 두 사람이 친구인 동안만 가능하다.
-- 여러 번 실행해도 안전하다.
create table if not exists public.duo_shoots (
  id uuid primary key default gen_random_uuid(),
  host uuid not null references public.profiles (id) on delete cascade,
  guest uuid not null references public.profiles (id) on delete cascade,
  status text not null default 'invited' check (status in ('invited', 'accepted', 'declined', 'canceled', 'expired', 'done')),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  host_camera text not null default 'unknown',
  guest_camera text not null default 'unknown',
  host_seen_at timestamptz,
  guest_seen_at timestamptz,
  host_photo text,        -- duo 저장소의 원본 경로
  guest_photo text,
  host_fit jsonb not null default '{"x":0,"y":0,"zoom":1}',   -- 완성본에서 내 컷의 위치·확대
  guest_fit jsonb not null default '{"x":0,"y":0,"zoom":1}',
  fit_version integer not null default 0,                     -- 누가 위치를 바꿀 때마다 1씩 오른다
  host_ok boolean not null default false,                     -- 지금 버전의 결과를 확인했는지
  guest_ok boolean not null default false,
  check (host <> guest)
);
create index if not exists duo_shoots_guest_idx on public.duo_shoots (guest, status);
create index if not exists duo_shoots_host_idx on public.duo_shoots (host, status);

alter table public.duo_shoots enable row level security;

drop policy if exists "participants read duo shoot" on public.duo_shoots;
create policy "participants read duo shoot" on public.duo_shoots for select to authenticated
  using (
    auth.uid() in (host, guest)
    and exists (
      select 1 from public.friendships f
      where f.status = 'accepted' and ((f.requester = host and f.addressee = guest) or (f.requester = guest and f.addressee = host))
    )
  );

create or replace function public.duo_is_friend(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.friendships f where f.status = 'accepted'
    and ((f.requester = a and f.addressee = b) or (f.requester = b and f.addressee = a)));
$$;
-- Supabase는 새 함수를 로그인 사용자에게 기본으로 열어 주므로, 내부용 함수는 역할까지 지정해서 닫는다.
revoke all on function public.duo_is_friend(uuid, uuid) from public, anon, authenticated;

-- 참여자 확인 + 시간이 지난 촬영을 만료 처리한 뒤 행을 잠가서 돌려준다.
create or replace function public.duo_lock(sid uuid) returns public.duo_shoots
language plpgsql security definer set search_path = public as $$
declare s public.duo_shoots;
begin
  select * into s from public.duo_shoots where id = sid for update;
  if s.id is null or auth.uid() is null or auth.uid() not in (s.host, s.guest) or not public.duo_is_friend(s.host, s.guest) then
    raise exception 'not a participant' using errcode = '42501';
  end if;
  -- 두 사진이 모두 올라온 뒤에는 시간이 지나도 결과를 만들 수 있게 둔다.
  if s.status in ('invited', 'accepted') and s.expires_at < clock_timestamp() and (s.host_photo is null or s.guest_photo is null) then
    update public.duo_shoots set status = 'expired' where id = sid returning * into s;
  end if;
  return s;
end $$;
revoke all on function public.duo_lock(uuid) from public, anon, authenticated;

-- 초대. 두 사람 사이에 진행 중인 촬영이 있으면 새로 만들지 않고 그것을 돌려준다. 초대는 5분 뒤 만료된다.
create or replace function public.duo_invite(friend uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); sid uuid;
begin
  if me is null or friend = me or not public.duo_is_friend(me, friend) then
    raise exception 'friends only' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtext(least(me, friend)::text || greatest(me, friend)::text));
  update public.duo_shoots set status = 'expired'
    where ((host = me and guest = friend) or (host = friend and guest = me))
      and status in ('invited', 'accepted') and expires_at < clock_timestamp() and (host_photo is null or guest_photo is null);
  select id into sid from public.duo_shoots
    where ((host = me and guest = friend) or (host = friend and guest = me)) and status in ('invited', 'accepted')
    order by created_at desc limit 1;
  if sid is null then
    insert into public.duo_shoots (host, guest, expires_at) values (me, friend, clock_timestamp() + interval '5 minutes') returning id into sid;
  end if;
  return sid;
end $$;

-- 수락·거절은 초대받은 사람만. 수락하면 15분 안에 촬영을 끝내야 한다.
create or replace function public.duo_respond(sid uuid, accept boolean) returns text
language plpgsql security definer set search_path = public as $$
declare s public.duo_shoots := public.duo_lock(sid);
begin
  if auth.uid() <> s.guest then raise exception 'only the invited friend can respond' using errcode = '42501'; end if;
  if s.status = 'invited' then
    update public.duo_shoots set status = case when accept then 'accepted' else 'declined' end,
      expires_at = case when accept then clock_timestamp() + interval '15 minutes' else expires_at end
      where id = sid returning * into s;
  end if;
  return s.status;
end $$;

create or replace function public.duo_cancel(sid uuid) returns text
language plpgsql security definer set search_path = public as $$
declare s public.duo_shoots := public.duo_lock(sid);
begin
  if s.status in ('invited', 'accepted') then
    update public.duo_shoots set status = 'canceled' where id = sid returning * into s;
  end if;
  return s.status;
end $$;

-- 화면이 열려 있는 동안 주기적으로 부른다: 내 접속·카메라 상태를 알리고 현재 상태와 서버 시각을 받는다.
create or replace function public.duo_ping(sid uuid, camera text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s public.duo_shoots := public.duo_lock(sid); me uuid := auth.uid(); t timestamptz := clock_timestamp();
begin
  if s.status in ('invited', 'accepted') then
    if me = s.host then
      update public.duo_shoots set host_seen_at = t, host_camera = coalesce(left(camera, 20), 'unknown') where id = sid returning * into s;
    else
      update public.duo_shoots set guest_seen_at = t, guest_camera = coalesce(left(camera, 20), 'unknown') where id = sid returning * into s;
    end if;
  end if;
  return to_jsonb(s) || jsonb_build_object('now', t);
end $$;

-- 완성본에서 내 컷의 위치·확대만 바꾼다. 결과가 달라지므로 두 사람의 확인은 다시 받는다.
create or replace function public.duo_adjust(sid uuid, x real, y real, zoom real) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s public.duo_shoots := public.duo_lock(sid); me uuid := auth.uid(); fit jsonb;
begin
  if s.status <> 'accepted' or s.host_photo is null or s.guest_photo is null then
    raise exception 'nothing to adjust' using errcode = '55000';
  end if;
  fit := jsonb_build_object('x', greatest(-1, least(1, coalesce(x, 0))), 'y', greatest(-1, least(1, coalesce(y, 0))),
    'zoom', greatest(1, least(2, coalesce(zoom, 1))));
  if me = s.host and s.host_fit <> fit then
    update public.duo_shoots set host_fit = fit, fit_version = fit_version + 1, host_ok = false, guest_ok = false where id = sid returning * into s;
  elsif me = s.guest and s.guest_fit <> fit then
    update public.duo_shoots set guest_fit = fit, fit_version = fit_version + 1, host_ok = false, guest_ok = false where id = sid returning * into s;
  end if;
  return to_jsonb(s);
end $$;

-- 결과 확인. 내가 본 버전이 지금 버전일 때만 인정한다(그 사이 친구가 위치를 바꿨으면 다시 봐야 한다).
create or replace function public.duo_confirm(sid uuid, version integer) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s public.duo_shoots := public.duo_lock(sid); me uuid := auth.uid();
begin
  if s.status = 'accepted' and s.host_photo is not null and s.guest_photo is not null and s.fit_version = version then
    update public.duo_shoots set host_ok = host_ok or me = host, guest_ok = guest_ok or me = guest where id = sid returning * into s;
  end if;
  return to_jsonb(s);
end $$;

-- 내 사진 확정. 파일은 duo 저장소의 <촬영>/<나>/<사진 id>.jpg에 먼저 올려 둔다. 한 번 확정하면 바꿀 수 없다.
create or replace function public.duo_submit(sid uuid, photo uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s public.duo_shoots := public.duo_lock(sid); me uuid := auth.uid(); p text;
begin
  p := sid::text || '/' || me::text || '/' || photo::text || '.jpg';
  if (me = s.host and s.host_photo is not null) or (me = s.guest and s.guest_photo is not null) then
    return to_jsonb(s);
  end if;
  if s.status <> 'accepted' then raise exception 'shoot is %', s.status using errcode = '55000'; end if;
  if not exists (select 1 from storage.objects o where o.bucket_id = 'duo' and o.name = p) then
    raise exception 'photo not uploaded' using errcode = '22023';
  end if;
  if me = s.host then
    update public.duo_shoots set host_photo = p where id = sid returning * into s;
  else
    update public.duo_shoots set guest_photo = p where id = sid returning * into s;
  end if;
  return to_jsonb(s);
end $$;

-- 합성 결과를 주고받기에 저장한다. 사진 메시지 id를 촬영 id로 써서 몇 번을 불러도 한 번만 저장된다.
create or replace function public.duo_finish(sid uuid, path text) returns uuid
language plpgsql security definer set search_path = public as $$
declare s public.duo_shoots := public.duo_lock(sid); me uuid := auth.uid(); other uuid;
begin
  if s.status = 'done' then return sid; end if;
  if s.status <> 'accepted' or s.host_photo is null or s.guest_photo is null or not (s.host_ok and s.guest_ok) then
    raise exception 'both people have to confirm the result' using errcode = '55000';
  end if;
  other := case when me = s.host then s.guest else s.host end;
  if path <> me::text || '/' || other::text || '/' || sid::text || '.jpg'
     or not exists (select 1 from storage.objects o where o.bucket_id = 'exchange' and o.name = path) then
    raise exception 'result not uploaded' using errcode = '22023';
  end if;
  insert into public.photo_messages (id, sender, recipient, image_path) values (sid, me, other, path) on conflict (id) do nothing;
  update public.duo_shoots set status = 'done' where id = sid;
  return sid;
end $$;

revoke all on function public.duo_invite(uuid), public.duo_respond(uuid, boolean), public.duo_cancel(uuid),
  public.duo_ping(uuid, text), public.duo_adjust(uuid, real, real, real), public.duo_confirm(uuid, integer),
  public.duo_submit(uuid, uuid), public.duo_finish(uuid, text) from public, anon;
grant execute on function public.duo_invite(uuid), public.duo_respond(uuid, boolean), public.duo_cancel(uuid),
  public.duo_ping(uuid, text), public.duo_adjust(uuid, real, real, real), public.duo_confirm(uuid, integer),
  public.duo_submit(uuid, uuid), public.duo_finish(uuid, text) to authenticated;

-- 원본 사진: 비공개 저장소. 올리는 것은 진행 중인 촬영의 참여자가 자기 폴더에만, 읽는 것은 그 촬영의 참여자만.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('duo', 'duo', false, 5242880, array['image/jpeg'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "upload my duo photo" on storage.objects;
create policy "upload my duo photo" on storage.objects for insert to authenticated
  with check (
    bucket_id = 'duo'
    and (storage.foldername(name))[2] = auth.uid()::text
    and exists (select 1 from public.duo_shoots s where s.id::text = (storage.foldername(name))[1] and s.status = 'accepted')
  );

drop policy if exists "participants read duo photos" on storage.objects;
create policy "participants read duo photos" on storage.objects for select to authenticated
  using (bucket_id = 'duo' and exists (select 1 from public.duo_shoots s where s.id::text = (storage.foldername(name))[1]));

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'duo_shoots') then
    alter publication supabase_realtime add table public.duo_shoots;
  end if;
end $$;
