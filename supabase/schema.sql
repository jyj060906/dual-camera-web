-- 듀얼 카메라: 계정·프로필·친구·팔로우 스키마
-- Supabase 대시보드 > SQL Editor에 붙여 넣어 실행한다. 여러 번 실행해도 안전하다.
--
-- 로그인은 "아이디 + 비밀번호"만 쓴다. Supabase Auth는 이메일 형식의 식별자가 필요해서
-- 아이디 `abc`를 `abc@id.dual-camera.example`로 바꿔 넣는다(실제 메일은 보내지 않는다).
-- 그래서 Auth 설정에서 "Confirm email"을 꺼야 한다. (README의 설정 안내 참고)

-- ───────────────────────── 프로필 ─────────────────────────
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  username text,                                  -- 아이디. 구글로 처음 들어온 사람은 정할 때까지 비어 있다.
  nickname text not null default '',
  bio text not null default '',
  avatar_url text,
  is_private boolean not null default false,      -- 비공개 계정이면 팔로우에 승인이 필요하다.
  created_at timestamptz not null default now(),
  constraint profiles_username_format check (username is null or username ~ '^[a-z0-9_]{4,20}$'),
  constraint profiles_nickname_len check (char_length(nickname) <= 30),
  constraint profiles_bio_len check (char_length(bio) <= 200)
);

-- 프로필 사진 주소는 http(s)만 허용한다(javascript: 같은 주소 차단). 로컬 개발은 http라서 http도 허용한다.
alter table public.profiles drop constraint if exists profiles_avatar_https;
alter table public.profiles drop constraint if exists profiles_avatar_url_scheme;
alter table public.profiles add constraint profiles_avatar_url_scheme
  check (avatar_url is null or avatar_url ~ '^https?://');

create unique index if not exists profiles_username_key on public.profiles (username);

alter table public.profiles enable row level security;

drop policy if exists "profiles readable by signed-in users" on public.profiles;
create policy "profiles readable by signed-in users"
  on public.profiles for select to authenticated using (true);

-- 프로필 행은 가입할 때 아래 트리거가 만들고, 본인 것만 고칠 수 있다(행을 직접 만들거나 지울 수는 없다).
drop policy if exists "users update own profile" on public.profiles;
create policy "users update own profile"
  on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

-- 아이디는 한 번 정하면 바꿀 수 없고, id는 바꿀 수 없다.
create or replace function public.profiles_guard() returns trigger
language plpgsql as $$
begin
  if new.id <> old.id then
    raise exception 'profile id cannot be changed';
  end if;
  if old.username is not null and new.username is distinct from old.username then
    raise exception 'username cannot be changed';
  end if;
  return new;
end $$;

drop trigger if exists profiles_guard on public.profiles;
create trigger profiles_guard before update on public.profiles
  for each row execute function public.profiles_guard();

-- 비공개 → 공개로 바꾸면 승인 대기 중이던 팔로우를 모두 승인한 것으로 바꾼다.
create or replace function public.profiles_privacy_changed() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if old.is_private and not new.is_private then
    update public.follows set status = 'accepted'
      where following = new.id and status = 'pending';
  end if;
  return new;
end $$;

-- 가입하면 프로필을 만든다. 아이디/비밀번호 가입은 이메일에서 아이디를 꺼내 쓰고(클라이언트가 보낸 값은 믿지 않는다),
-- 구글은 아이디를 비워 둔다.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  uname text;
begin
  if new.email like '%@id.dual-camera.example' then
    uname := lower(split_part(new.email, '@', 1));
  end if;
  insert into public.profiles (id, username, nickname, avatar_url)
  values (
    new.id,
    uname,
    coalesce(
      nullif(new.raw_user_meta_data ->> 'full_name', ''),
      nullif(new.raw_user_meta_data ->> 'name', ''),
      uname,
      ''
    ),
    coalesce(
      nullif(new.raw_user_meta_data ->> 'avatar_url', ''),
      nullif(new.raw_user_meta_data ->> 'picture', '')
    )
  );
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- 가입 전에 아이디가 비어 있는지 확인한다(로그인 전이라 anon도 부를 수 있다).
create or replace function public.username_available(name text) returns boolean
language sql stable security definer set search_path = public as $$
  select not exists (select 1 from public.profiles where username = lower(name));
$$;

revoke all on function public.username_available(text) from public;
grant execute on function public.username_available(text) to anon, authenticated;

-- ───────────────────────── 친구 (서로 수락한 관계) ─────────────────────────
create table if not exists public.friendships (
  requester uuid not null references auth.users (id) on delete cascade,
  addressee uuid not null references auth.users (id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted')),
  created_at timestamptz not null default now(),
  primary key (requester, addressee),
  check (requester <> addressee)
);

-- 두 사람 사이에는 요청·친구 관계가 한 줄만 있을 수 있다(A→B와 B→A를 동시에 만들 수 없다).
create unique index if not exists friendships_pair_key
  on public.friendships (least(requester, addressee), greatest(requester, addressee));

alter table public.friendships enable row level security;

drop policy if exists "friendships visible to the two people" on public.friendships;
create policy "friendships visible to the two people"
  on public.friendships for select to authenticated
  using (auth.uid() in (requester, addressee));

drop policy if exists "send friend request" on public.friendships;
create policy "send friend request"
  on public.friendships for insert to authenticated
  with check (requester = auth.uid() and status = 'pending');

-- 받은 사람만 수락할 수 있다.
drop policy if exists "accept friend request" on public.friendships;
create policy "accept friend request"
  on public.friendships for update to authenticated
  using (addressee = auth.uid() and status = 'pending')
  with check (addressee = auth.uid() and status = 'accepted');

-- 거절·취소·친구 끊기: 둘 중 누구든 지울 수 있다.
drop policy if exists "remove friendship" on public.friendships;
create policy "remove friendship"
  on public.friendships for delete to authenticated
  using (auth.uid() in (requester, addressee));

create or replace function public.friendships_guard() returns trigger
language plpgsql as $$
begin
  if new.requester <> old.requester or new.addressee <> old.addressee then
    raise exception 'friendship parties cannot be changed';
  end if;
  return new;
end $$;

drop trigger if exists friendships_guard on public.friendships;
create trigger friendships_guard before update on public.friendships
  for each row execute function public.friendships_guard();

-- 어떤 사람의 친구 수(요청을 수락한 친구만). 숫자만 알려 주고 누구인지는 알려 주지 않는다.
create or replace function public.friend_count(uid uuid) returns integer
language sql stable security definer set search_path = public as $$
  select count(*)::integer from public.friendships
  where status = 'accepted' and (requester = uid or addressee = uid);
$$;
revoke all on function public.friend_count(uuid) from public;
grant execute on function public.friend_count(uuid) to authenticated;


-- ───────────────────────── 팔로우 (한쪽이 구독하는 관계) ─────────────────────────
create table if not exists public.follows (
  follower uuid not null references auth.users (id) on delete cascade,
  following uuid not null references auth.users (id) on delete cascade,
  status text not null default 'accepted' check (status in ('pending', 'accepted')),
  created_at timestamptz not null default now(),
  primary key (follower, following),
  check (follower <> following)
);

create index if not exists follows_following_idx on public.follows (following);

alter table public.follows enable row level security;

-- 승인된 팔로우는 누구나 센다(팔로워·팔로잉 수 표시). 대기 중인 요청은 당사자만 본다.
drop policy if exists "follows readable" on public.follows;
create policy "follows readable"
  on public.follows for select to authenticated
  using (status = 'accepted' or auth.uid() in (follower, following));

drop policy if exists "follow someone" on public.follows;
create policy "follow someone"
  on public.follows for insert to authenticated
  with check (follower = auth.uid());

-- 팔로우를 받는 사람만 대기 중인 요청을 승인할 수 있다.
drop policy if exists "approve follow request" on public.follows;
create policy "approve follow request"
  on public.follows for update to authenticated
  using (following = auth.uid() and status = 'pending')
  with check (following = auth.uid() and status = 'accepted');

-- 언팔로우·요청 취소·거절·팔로워 삭제
drop policy if exists "remove follow" on public.follows;
create policy "remove follow"
  on public.follows for delete to authenticated
  using (auth.uid() in (follower, following));

-- 상태는 클라이언트가 정하지 못하게 서버에서 정한다: 비공개 계정이면 승인 대기, 아니면 바로 승인.
create or replace function public.follows_set_status() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.status := case
    when exists (select 1 from public.profiles p where p.id = new.following and p.is_private)
    then 'pending' else 'accepted' end;
  return new;
end $$;

drop trigger if exists follows_set_status on public.follows;
create trigger follows_set_status before insert on public.follows
  for each row execute function public.follows_set_status();

create or replace function public.follows_guard() returns trigger
language plpgsql as $$
begin
  if new.follower <> old.follower or new.following <> old.following then
    raise exception 'follow parties cannot be changed';
  end if;
  return new;
end $$;

drop trigger if exists follows_guard on public.follows;
create trigger follows_guard before update on public.follows
  for each row execute function public.follows_guard();

-- (follows 테이블이 만들어진 뒤에 연결한다)
drop trigger if exists profiles_privacy_changed on public.profiles;
create trigger profiles_privacy_changed after update of is_private on public.profiles
  for each row execute function public.profiles_privacy_changed();

-- ───────────────────────── 프로필 사진 저장소 ─────────────────────────
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', true, 2097152, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "avatars are public" on storage.objects;
create policy "avatars are public"
  on storage.objects for select using (bucket_id = 'avatars');

-- 파일은 본인 폴더(avatars/<내 id>/...)에만 올리고 고치고 지울 수 있다.
drop policy if exists "upload own avatar" on storage.objects;
create policy "upload own avatar"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "update own avatar" on storage.objects;
create policy "update own avatar"
  on storage.objects for update to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "delete own avatar" on storage.objects;
create policy "delete own avatar"
  on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);

-- ───────────────────────── 게시물(내 피드) ─────────────────────────
-- 합성이 끝난 듀얼샷 한 장(두 사진 + 프레임이 이미 합쳐진 이미지)을 게시물 하나로 저장한다.
-- 아직 정하지 않은 것(순서 적용 화면, 수정·삭제 규칙, 친구공개·비공개 계정의 열람 범위)은 규칙을 만들지 않았다.
--  · 읽기: 본인 것 + "공개 계정(is_private = false)의 공개(public) 게시물"을 로그인한 누구나.
--    친구공개 게시물을 친구에게, 비공개 계정의 공개 게시물을 누구에게 보일지, 로그인하지 않은 사람이 볼 수 있는지는
--    우선순위가 정해진 뒤에 추가한다(그 전까지는 모두 막혀 있다).
--  · 삭제: 본인 게시물만 지울 수 있다. 행을 완전히 지우고(기록을 남기지 않는다), 댓글·좋아요도 함께 지워진다.
--  · 수정: 순서(sort_order)만 가능. 그 밖의 항목은 수정 허용 범위가 정해질 때까지 막아 둔다.
create table if not exists public.posts (
  id uuid primary key default gen_random_uuid(),
  author uuid not null references public.profiles (id) on delete cascade,
  image_path text not null check (char_length(image_path) between 1 and 300),
  caption text not null default '' check (char_length(caption) <= 500),
  visibility text not null check (visibility in ('public', 'friends', 'private')),
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists posts_author_order_idx on public.posts (author, sort_order, created_at desc);

alter table public.posts enable row level security;

drop policy if exists "read own posts" on public.posts;
create policy "read own posts" on public.posts for select to authenticated
  using (author = auth.uid());

drop policy if exists "create own posts" on public.posts;
create policy "create own posts" on public.posts for insert to authenticated
  with check (author = auth.uid() and image_path like auth.uid()::text || '/%');

drop policy if exists "delete own posts" on public.posts;
create policy "delete own posts" on public.posts for delete to authenticated
  using (author = auth.uid());

drop policy if exists "reorder own posts" on public.posts;
create policy "reorder own posts" on public.posts for update to authenticated
  using (author = auth.uid()) with check (author = auth.uid());

create or replace function public.posts_guard() returns trigger
language plpgsql as $$
begin
  if new.id <> old.id or new.author <> old.author or new.image_path <> old.image_path
     or new.caption <> old.caption or new.visibility <> old.visibility
     or new.created_at <> old.created_at then
    raise exception 'only sort_order can be changed' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists posts_guard on public.posts;
create trigger posts_guard before update on public.posts
  for each row execute function public.posts_guard();

-- 새 게시물은 맨 앞(가장 작은 순서보다 앞)에 놓는다. 기본 정렬은 확정 전이라 임시 값이다.
create or replace function public.posts_default_order() returns trigger
language plpgsql as $$
begin
  select coalesce(min(sort_order), 0) - 1 into new.sort_order from public.posts where author = new.author;
  return new;
end $$;
drop trigger if exists posts_default_order on public.posts;
create trigger posts_default_order before insert on public.posts
  for each row execute function public.posts_default_order();

-- 게시물 이미지: 비공개 저장소. 본인 폴더(posts/<내 id>/...)만 올리고 읽을 수 있다(서명된 주소로 보여 준다).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('posts', 'posts', false, 5242880, array['image/jpeg'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "read own post images" on storage.objects;
create policy "read own post images"
  on storage.objects for select to authenticated
  using (bucket_id = 'posts' and (storage.foldername(name))[1] = auth.uid()::text);

-- 게시물을 지울 때 앱이 내 폴더의 이미지 파일도 함께 지운다.
drop policy if exists "delete own post images" on storage.objects;
create policy "delete own post images"
  on storage.objects for delete to authenticated
  using (bucket_id = 'posts' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "upload own post images" on storage.objects;
create policy "upload own post images"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'posts' and (storage.foldername(name))[1] = auth.uid()::text);

-- ───────────────────────── 좋아요·댓글 ─────────────────────────
-- 게시물 전체에 대한 좋아요와 댓글이다(함께 듀얼의 참여 사진 단위가 아니다).
-- "이 게시물을 읽을 수 있는 사람"만 달 수 있다: exists (select 1 from posts ...)는 posts의 읽기 규칙을 그대로 따른다.
-- 지금 posts는 본인만 읽을 수 있으므로 본인 게시물에만 달린다. 친구·팔로워가 보는 범위가 정해져
-- posts 읽기 규칙이 넓어지면 이 규칙도 함께 넓어진다.
create table if not exists public.post_likes (
  post_id uuid not null references public.posts (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);

alter table public.post_likes enable row level security;

drop policy if exists "read likes of readable posts" on public.post_likes;
create policy "read likes of readable posts" on public.post_likes for select to authenticated
  using (exists (select 1 from public.posts p where p.id = post_id));

drop policy if exists "like a readable post" on public.post_likes;
create policy "like a readable post" on public.post_likes for insert to authenticated
  with check (user_id = auth.uid() and exists (select 1 from public.posts p where p.id = post_id));

drop policy if exists "remove my like" on public.post_likes;
create policy "remove my like" on public.post_likes for delete to authenticated
  using (user_id = auth.uid());

-- 댓글. 게시물 전체에 다는 글이다.
--  · "이 게시물을 읽을 수 있는 사람"만 읽고 쓸 수 있다(posts의 읽기 규칙을 그대로 따른다).
--  · 본인 댓글만 수정·삭제할 수 있다. 삭제는 행을 완전히 지운다(기록을 남기지 않는다).
--  · 게시물이나 계정이 지워지면 댓글도 함께 지워진다(on delete cascade).
--  · 예전 버전(author/body/deleted_at 컬럼)의 테이블이 남아 있으면 지우고 새로 만든다. 그 테이블에 있던 댓글은 사라진다.
do $$
begin
  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'post_comments' and column_name = 'author') then
    drop table public.post_comments cascade;
  end if;
end $$;

create table if not exists public.post_comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  content text not null check (char_length(btrim(content)) between 1 and 300),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists post_comments_post_idx on public.post_comments (post_id, created_at);
create index if not exists post_comments_created_idx on public.post_comments (created_at);

alter table public.post_comments enable row level security;

drop policy if exists "read comments of readable posts" on public.post_comments;
create policy "read comments of readable posts" on public.post_comments for select to authenticated
  using (exists (select 1 from public.posts p where p.id = post_id));

drop policy if exists "comment on a readable post" on public.post_comments;
create policy "comment on a readable post" on public.post_comments for insert to authenticated
  with check (user_id = auth.uid() and exists (select 1 from public.posts p where p.id = post_id));

drop policy if exists "edit my comment" on public.post_comments;
create policy "edit my comment" on public.post_comments for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

drop policy if exists "delete my comment" on public.post_comments;
create policy "delete my comment" on public.post_comments for delete to authenticated
  using (user_id = auth.uid());

-- 바꿀 수 있는 것은 내용(content)뿐이다. updated_at은 서버 시각으로 채운다.
create or replace function public.post_comments_guard() returns trigger
language plpgsql as $$
begin
  if new.id <> old.id or new.post_id <> old.post_id or new.user_id <> old.user_id
     or new.created_at <> old.created_at then
    raise exception 'only content can be edited' using errcode = '42501';
  end if;
  new.updated_at := case when new.content <> old.content then now() else old.updated_at end;
  return new;
end $$;
drop trigger if exists post_comments_guard on public.post_comments;
create trigger post_comments_guard before update on public.post_comments
  for each row execute function public.post_comments_guard();

-- ───────────────────────── 다른 사람의 공개 게시물 열람 ─────────────────────────
-- 전체 공개(public) 게시물은 로그인한 누구나 볼 수 있다. 친구만(friends)은 아래 규칙대로 친구가, 나만 보기(private)는 본인만 본다.
-- 계정 공개·비공개(profiles.is_private)는 더 쓰지 않는다. 기존 DB는 migrations/2026-12-09-simplify-visibility.sql을 먼저 실행해야 한다.
-- (좋아요·댓글 규칙은 "이 게시물을 읽을 수 있는가"를 따라가므로 이 규칙으로 함께 넓어진다.)
create index if not exists posts_image_path_idx on public.posts (image_path);

drop policy if exists "read public posts of public accounts" on public.posts;
drop policy if exists "read public posts" on public.posts;
create policy "read public posts" on public.posts for select to authenticated
  using (visibility = 'public');

-- 이미지 파일도 같은 기준이다: 게시물을 읽을 수 있으면(위 규칙 또는 본인) 그 이미지를 읽을 수 있다.
drop policy if exists "read images of readable posts" on storage.objects;
create policy "read images of readable posts"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'posts'
    and exists (select 1 from public.posts p where p.image_path = objects.name)
  );

-- ───────────────────────── 친구공개 게시물: 수락한 친구가 열람 ─────────────────────────
-- 기획서 6장: 친구공개 게시물은 서로 수락한 친구만 볼 수 있다. (요청 중인 상태는 친구가 아니다.)
-- 이미 있는 규칙(본인 것, 공개 계정의 공개 게시물)에 더해진다. 비공개(private) 게시물은 여전히 본인만 본다.
-- 비공개 계정의 "공개" 게시물을 친구에게 보일지는 아직 정해지지 않아 열지 않았다(친구공개로 올린 것만 보인다).
-- 좋아요·댓글·이미지 파일 규칙은 "게시물을 읽을 수 있는가"를 따라가므로 이 규칙으로 함께 넓어진다.
drop policy if exists "read friends-only posts of accepted friends" on public.posts;
create policy "read friends-only posts of accepted friends" on public.posts for select to authenticated
  using (
    visibility = 'friends'
    and exists (
      select 1 from public.friendships f
      where f.status = 'accepted'
        and ((f.requester = auth.uid() and f.addressee = author) or (f.addressee = auth.uid() and f.requester = author))
    )
  );

-- ───────────────────────── 실시간 알림 ─────────────────────────
-- 홈의 친구 요청·새 댓글 알림 점이 새로고침 없이 바뀌도록, 요청 테이블의 변경을 Realtime으로 내보낸다.
-- (받는 쪽은 RLS 규칙에 따라 자기 행의 변경만 받는다.)
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'friendships') then
      alter publication supabase_realtime add table public.friendships;
    end if;
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'follows') then
      alter publication supabase_realtime add table public.follows;
    end if;
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'post_comments') then
      alter publication supabase_realtime add table public.post_comments;
    end if;
  end if;
end $$;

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
