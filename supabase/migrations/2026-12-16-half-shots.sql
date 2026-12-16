-- ───────────────────────── 주고받기: 반쪽 사진 ─────────────────────────
-- 먼저 보낸 사람이 왼쪽, 받는 사람이 오른쪽 컷이다. 첫 반쪽이 접수된 서버 시각부터 24시간 안에 두 번째 반쪽이 접수되면 완성된다.
-- 상태는 아래 함수로만 바꾼다(테이블에 직접 쓰는 정책이 없다). 읽기는 참여한 두 사람이 친구인 동안만 가능하다.
-- "만료"는 따로 저장하지 않는다: status = 'waiting'이고 expires_at이 지난 것이 만료다. 완성본은 만료되지 않는다.
-- 여러 번 실행해도 안전하다.
create table if not exists public.half_shots (
  id uuid primary key,                       -- 보내는 쪽이 정한다(재시도해도 하나만 생긴다)
  sender uuid not null references public.profiles (id) on delete cascade,
  recipient uuid not null references public.profiles (id) on delete cascade,
  left_path text not null,
  right_path text,
  result_path text,
  status text not null default 'waiting' check (status in ('waiting', 'done')),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '24 hours',
  seen_at timestamptz,                       -- 받는 사람이 첫 반쪽을 확인한 시각
  completed_at timestamptz,
  check (sender <> recipient)
);
create index if not exists half_shots_recipient_idx on public.half_shots (recipient, status);
create index if not exists half_shots_sender_idx on public.half_shots (sender, created_at desc);

alter table public.half_shots enable row level security;

create or replace function public.half_is_friend(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.friendships f where f.status = 'accepted'
    and ((f.requester = a and f.addressee = b) or (f.requester = b and f.addressee = a)));
$$;
-- 정책 안에서 부르는 함수라 로그인 사용자에게 실행 권한이 있어야 한다. 남의 친구 관계를 물어볼 수 없게 당사자일 때만 답한다.
create or replace function public.half_can_see(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select auth.uid() in (a, b) and public.half_is_friend(a, b);
$$;
revoke all on function public.half_is_friend(uuid, uuid) from public, anon, authenticated;
revoke all on function public.half_can_see(uuid, uuid) from public, anon;
grant execute on function public.half_can_see(uuid, uuid) to authenticated;

drop policy if exists "participants read half shots" on public.half_shots;
create policy "participants read half shots" on public.half_shots for select to authenticated
  using (public.half_can_see(sender, recipient));

-- 남은 시간은 기기 시계가 아니라 서버 시각으로 계산한다.
create or replace function public.half_now() returns timestamptz
language sql volatile as $$ select clock_timestamp() $$;

-- 첫 반쪽 접수. 파일은 half 저장소의 <촬영>/<나>/<사진>.jpg에 먼저 올려 둔다. 같은 id로 다시 불러도 하나만 생긴다.
create or replace function public.half_send(sid uuid, friend uuid, path text) returns uuid
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); s public.half_shots; t timestamptz;
begin
  if me is null or friend = me or not public.half_is_friend(me, friend) then
    raise exception 'friends only' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtext(sid::text));
  select * into s from public.half_shots where id = sid;
  if s.id is not null then
    if s.sender <> me or s.recipient <> friend then raise exception 'not yours' using errcode = '42501'; end if;
    return sid;
  end if;
  if path is null or path not like sid::text || '/' || me::text || '/%.jpg'
     or not exists (select 1 from storage.objects o where o.bucket_id = 'half' and o.name = path) then
    raise exception 'photo not uploaded' using errcode = '22023';
  end if;
  t := clock_timestamp();
  insert into public.half_shots (id, sender, recipient, left_path, created_at, expires_at)
    values (sid, me, friend, path, t, t + interval '24 hours');
  return sid;
end $$;

-- 받는 사람이 첫 반쪽을 확인함(읽음). 기간은 늘어나지 않는다.
create or replace function public.half_seen(sid uuid) returns void
language sql security definer set search_path = public as $$
  update public.half_shots set seen_at = clock_timestamp()
  where id = sid and recipient = auth.uid() and seen_at is null and public.half_is_friend(sender, recipient);
$$;

-- 두 번째 반쪽 접수 = 완성. 오른쪽 컷과 완성본을 올린 뒤 한 번에 확정한다. 이미 완성됐으면 처음 것을 그대로 둔다.
create or replace function public.half_complete(sid uuid, right_photo text, result text) returns text
language plpgsql security definer set search_path = public as $$
declare s public.half_shots; me uuid := auth.uid(); prefix text;
begin
  select * into s from public.half_shots where id = sid for update;
  if s.id is null or me is null or me <> s.recipient or not public.half_is_friend(s.sender, s.recipient) then
    raise exception 'not the recipient' using errcode = '42501';
  end if;
  if s.status = 'done' then return 'done'; end if;
  if s.expires_at <= clock_timestamp() then return 'expired'; end if;
  prefix := sid::text || '/' || me::text || '/';
  if right_photo is null or result is null or right_photo = result
     or right_photo not like prefix || '%.jpg' or result not like prefix || '%.jpg'
     or (select count(*) from storage.objects o where o.bucket_id = 'half' and o.name in (right_photo, result)) <> 2 then
    raise exception 'photo not uploaded' using errcode = '22023';
  end if;
  update public.half_shots set right_path = right_photo, result_path = result, status = 'done',
    completed_at = clock_timestamp(), seen_at = coalesce(seen_at, clock_timestamp()) where id = sid;
  return 'done';
end $$;

revoke all on function public.half_now(), public.half_send(uuid, uuid, text), public.half_seen(uuid), public.half_complete(uuid, text, text) from public, anon;
grant execute on function public.half_now(), public.half_send(uuid, uuid, text), public.half_seen(uuid), public.half_complete(uuid, text, text) to authenticated;

-- 비공개 저장소. 올리기: 자기 폴더에만. 새 촬영(행이 아직 없음)이거나, 내가 받은 만료 전의 촬영일 때.
-- 읽기: 그 촬영의 두 참여자만(올리고 아직 접수 전인 내 파일은 나만).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('half', 'half', false, 5242880, array['image/jpeg'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

create or replace function public.half_can_upload(folder text) returns boolean
language sql stable security definer set search_path = public as $$
  select folder ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' and (
    not exists (select 1 from public.half_shots s where s.id::text = folder)
    or exists (select 1 from public.half_shots s where s.id::text = folder and s.recipient = auth.uid()
      and s.status = 'waiting' and s.expires_at > clock_timestamp() and public.half_is_friend(s.sender, s.recipient))
  );
$$;
revoke all on function public.half_can_upload(text) from public, anon;
grant execute on function public.half_can_upload(text) to authenticated;

drop policy if exists "upload my half photo" on storage.objects;
create policy "upload my half photo" on storage.objects for insert to authenticated
  with check (
    bucket_id = 'half'
    and (storage.foldername(name))[2] = auth.uid()::text
    and public.half_can_upload((storage.foldername(name))[1])
  );

drop policy if exists "participants read half photos" on storage.objects;
create policy "participants read half photos" on storage.objects for select to authenticated
  using (
    bucket_id = 'half'
    and (
      exists (select 1 from public.half_shots s where s.id::text = (storage.foldername(name))[1]
        and name in (s.left_path, s.right_path, s.result_path))
      or (storage.foldername(name))[2] = auth.uid()::text
    )
  );

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'half_shots') then
    alter publication supabase_realtime add table public.half_shots;
  end if;
end $$;
