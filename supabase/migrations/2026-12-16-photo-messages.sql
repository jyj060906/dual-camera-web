-- ───────────────────────── 친구끼리 사진 주고받기 ─────────────────────────
-- 사진 한 장(합성이 끝난 듀얼샷)을 친구 한 사람에게 보낸다. 게시물(posts)과는 별개다.
-- 보낸 사람과 받는 사람만, 그리고 둘이 "수락한 친구"인 동안에만 읽을 수 있다(친구를 끊으면 둘 다 볼 수 없다).
-- Supabase SQL Editor에 붙여 넣어 실행한다. 여러 번 실행해도 안전하다(schema.sql을 먼저 실행해 둔 DB에 적용).
create table if not exists public.photo_messages (
  id uuid primary key default gen_random_uuid(),
  sender uuid not null references public.profiles (id) on delete cascade,
  recipient uuid not null references public.profiles (id) on delete cascade,
  image_path text not null unique check (char_length(image_path) between 1 and 300),
  reply_to uuid references public.photo_messages (id) on delete set null,
  created_at timestamptz not null default now(),
  read_at timestamptz,
  check (sender <> recipient)
);
create index if not exists photo_messages_recipient_idx on public.photo_messages (recipient, read_at);
create index if not exists photo_messages_pair_idx on public.photo_messages (sender, recipient, created_at);

alter table public.photo_messages enable row level security;

drop policy if exists "read photos between friends" on public.photo_messages;
create policy "read photos between friends" on public.photo_messages for select to authenticated
  using (
    auth.uid() in (sender, recipient)
    and exists (
      select 1 from public.friendships f
      where f.status = 'accepted'
        and ((f.requester = sender and f.addressee = recipient) or (f.requester = recipient and f.addressee = sender))
    )
  );

-- 보내는 사람은 자기 자신이고, 받는 사람은 수락한 친구여야 하며, 파일은 "내 폴더/받는 사람 폴더" 안에 있어야 한다.
drop policy if exists "send photo to a friend" on public.photo_messages;
create policy "send photo to a friend" on public.photo_messages for insert to authenticated
  with check (
    sender = auth.uid()
    and image_path like auth.uid()::text || '/' || recipient::text || '/%'
    and exists (
      select 1 from public.friendships f
      where f.status = 'accepted'
        and ((f.requester = auth.uid() and f.addressee = recipient) or (f.addressee = auth.uid() and f.requester = recipient))
    )
  );

-- 읽음 표시는 받은 사람만(그 밖의 항목은 아래 트리거가 막는다).
drop policy if exists "recipient marks photo read" on public.photo_messages;
create policy "recipient marks photo read" on public.photo_messages for update to authenticated
  using (recipient = auth.uid())
  with check (recipient = auth.uid());

-- 시각과 읽음 상태는 서버가 정한다. 답장 대상은 같은 두 사람 사이의 사진이어야 한다.
-- (정책 안에서 같은 테이블을 다시 읽으면 재귀 오류가 나서 트리거에서 확인한다.)
create or replace function public.photo_messages_before_insert() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.created_at := now();
  new.read_at := null;
  if new.reply_to is not null and not exists (
    select 1 from public.photo_messages m
    where m.id = new.reply_to
      and ((m.sender = new.sender and m.recipient = new.recipient) or (m.sender = new.recipient and m.recipient = new.sender))
  ) then
    raise exception 'reply target is not part of this conversation' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists photo_messages_before_insert on public.photo_messages;
create trigger photo_messages_before_insert before insert on public.photo_messages
  for each row execute function public.photo_messages_before_insert();

create or replace function public.photo_messages_guard() returns trigger
language plpgsql as $$
begin
  -- 답장 대상이 지워지면 reply_to가 비워지는 것은 허용한다.
  if new.id <> old.id or new.sender <> old.sender or new.recipient <> old.recipient
     or new.image_path <> old.image_path or new.created_at <> old.created_at
     or (new.reply_to is distinct from old.reply_to and new.reply_to is not null) then
    raise exception 'only read_at can be changed' using errcode = '42501';
  end if;
  if new.read_at is distinct from old.read_at then
    new.read_at := coalesce(old.read_at, now()); -- 한 번 읽음이 되면 되돌릴 수 없다.
  end if;
  return new;
end $$;
drop trigger if exists photo_messages_guard on public.photo_messages;
create trigger photo_messages_guard before update on public.photo_messages
  for each row execute function public.photo_messages_guard();

-- 파일: 비공개 저장소. 경로는 <보낸 사람>/<받는 사람>/<사진 id>.jpg
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('exchange', 'exchange', false, 5242880, array['image/jpeg'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "upload photo for a friend" on storage.objects;
create policy "upload photo for a friend" on storage.objects for insert to authenticated
  with check (
    bucket_id = 'exchange'
    and (storage.foldername(name))[1] = auth.uid()::text
    and exists (
      select 1 from public.friendships f
      where f.status = 'accepted'
        and ((f.requester = auth.uid() and f.addressee::text = (storage.foldername(name))[2])
          or (f.addressee = auth.uid() and f.requester::text = (storage.foldername(name))[2]))
    )
  );

-- 읽기는 "그 사진 메시지를 읽을 수 있는 사람"만(위의 읽기 규칙을 그대로 따른다).
drop policy if exists "read exchanged photo" on storage.objects;
create policy "read exchanged photo" on storage.objects for select to authenticated
  using (bucket_id = 'exchange' and exists (select 1 from public.photo_messages m where m.image_path = objects.name));

-- 새 사진 알림 점이 새로고침 없이 바뀌도록 Realtime으로 내보낸다(받는 쪽은 자기 행만 받는다).
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'photo_messages') then
    alter publication supabase_realtime add table public.photo_messages;
  end if;
end $$;
