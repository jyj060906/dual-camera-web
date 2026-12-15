-- 공개 범위를 세 가지(전체 공개·친구만·나만 보기)로 단순화하는 마이그레이션.
-- Supabase 대시보드 > SQL Editor에 전체를 붙여 넣고 Run 한다. 여러 번 실행해도 안전하다.
--
-- 저장 값은 그대로다: public = 전체 공개, friends = 친구만, private = 나만 보기.
-- 달라지는 것은 하나뿐이다. 예전에는 "비공개 계정"이 올린 public 글이 본인에게만 보였다.
-- 전체 공개 규칙에서 계정 설정을 빼면 그 글이 갑자기 모두에게 열리므로,
-- 지금 보이는 범위(본인만)를 지키도록 먼저 private(나만 보기)으로 바꿔 둔다.
-- 작성자가 직접 바꾸기 전까지 기존 글의 공개 범위는 지금과 같다.

-- 1) 기존 글의 공개 범위 보존(공개 범위 수정을 막는 posts_guard 트리거를 잠깐 끈다)
alter table public.posts disable trigger posts_guard;
update public.posts p
  set visibility = 'private'
  from public.profiles pr
  where pr.id = p.author and pr.is_private and p.visibility = 'public';
alter table public.posts enable trigger posts_guard;

-- 2) 계정 비공개 설정은 더 쓰지 않는다(컬럼은 남겨 두고 값만 끈다)
update public.profiles set is_private = false where is_private;

-- 3) 전체 공개 글은 로그인한 누구나 읽는다
drop policy if exists "read public posts of public accounts" on public.posts;
drop policy if exists "read public posts" on public.posts;
create policy "read public posts" on public.posts for select to authenticated
  using (visibility = 'public');

-- 팔로우 테이블(follows)은 지우지 않고 남겨 둔다. 앱 화면에서는 쓰지 않는다.
