import EmbeddedPostgres from "embedded-postgres";
import pg from "pg";
import fs from "fs";
import os from "os";
import path from "path";

// 사용법: npm i --no-save embedded-postgres pg && node supabase/tests/rls.test.mjs
// 임시 Postgres를 띄워 supabase/schema.sql의 규칙(RLS·트리거)을 시나리오별로 확인한다. 끝나면 정리된다.
const here = path.dirname(new URL(import.meta.url).pathname);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dual-camera-rls-"));
const schema = fs.readFileSync(path.join(here, "..", "schema.sql"), "utf8");
const server = new EmbeddedPostgres({ databaseDir: `${dir}/data`, user: "postgres", password: "pw", port: 54329, persistent: false });
await server.initialise();
await server.start();
const admin = new pg.Client({ host: "localhost", port: 54329, user: "postgres", password: "pw", database: "postgres" });
await admin.connect();

// Supabase가 기본으로 제공하는 것들을 흉내 낸다(역할, auth.uid(), auth.users, storage)
await admin.query(`
  create role anon nologin; create role authenticated nologin;
  create schema auth;
  create table auth.users (id uuid primary key default gen_random_uuid(), email text unique, raw_user_meta_data jsonb default '{}'::jsonb);
  create function auth.uid() returns uuid language sql stable as $$
    select coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''), (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'))::uuid $$;
  create schema storage;
  create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
  create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text, owner uuid);
  alter table storage.objects enable row level security;
  create function storage.foldername(name text) returns text[] language sql as $$ select _parts[1:array_length(_parts,1)-1] from string_to_array(name,'/') as _parts $$;
  grant usage on schema public, auth, storage to anon, authenticated;
  grant execute on function auth.uid() to anon, authenticated;
  grant execute on function storage.foldername(text) to anon, authenticated;
  alter default privileges in schema public grant all on tables to anon, authenticated;
  alter default privileges in schema public grant all on functions to anon, authenticated;
  grant select, insert, update, delete on storage.objects to anon, authenticated;
`);

await admin.query(schema);
await admin.query(schema); // 두 번 실행해도 되는지(멱등성)
console.log("schema applied twice OK");

let pass = 0, fail = 0;
const ok = (name, cond, extra = "") => { if (cond) pass++; else fail++; console.log(`${cond ? "PASS" : "FAIL"}  ${name}${extra ? "  (" + extra + ")" : ""}`); };

async function as(uid, sql, params = []) {
  const c = new pg.Client({ host: "localhost", port: 54329, user: "postgres", password: "pw", database: "postgres" });
  await c.connect();
  try {
    await c.query("begin");
    await c.query(uid ? "set local role authenticated" : "set local role anon");
    if (uid) await c.query("select set_config('request.jwt.claim.sub', $1, true)", [uid]);
    const r = await c.query(sql, params);
    await c.query("commit");
    return { rows: r.rows, count: r.rowCount };
  } catch (e) {
    await c.query("rollback").catch(() => {});
    return { error: e.code, message: e.message };
  } finally { await c.end(); }
}
const signup = async (email, meta = {}) => (await admin.query("insert into auth.users (email, raw_user_meta_data) values ($1,$2) returning id", [email, JSON.stringify(meta)])).rows[0].id;

// ── 가입 트리거 ──
const alice = await signup("alice@id.dual-camera.example");
const bob = await signup("bobby@id.dual-camera.example");
const carol = await signup("carol@gmail.com", { full_name: "Carol K", picture: "https://example.com/c.jpg" });
const mallory = await signup("mallory@id.dual-camera.example", { username: "victim" });
const prof = async (id) => (await admin.query("select * from profiles where id=$1", [id])).rows[0];
ok("아이디 가입: 이메일에서 아이디를 꺼내 프로필 생성", (await prof(alice)).username === "alice" && (await prof(alice)).nickname === "alice");
ok("구글 가입: 아이디 비어 있고 이름·사진 가져옴", (await prof(carol)).username === null && (await prof(carol)).nickname === "Carol K" && (await prof(carol)).avatar_url === "https://example.com/c.jpg");
ok("클라이언트가 보낸 username(메타데이터)은 무시", (await prof(mallory)).username === "mallory");
let r = await admin.query("insert into auth.users (email) values ('ab@id.dual-camera.example')").catch((e) => ({ error: e.code }));
ok("너무 짧은 아이디는 가입 거부(check)", r.error === "23514", r.error);
r = await admin.query("insert into auth.users (email) values ('ALICE@id.dual-camera.example')").catch((e) => ({ error: e.code }));
ok("대소문자만 다른 같은 아이디는 가입 거부(unique)", r.error === "23505", r.error);

// ── 아이디 확인 RPC ──
ok("username_available: 새 아이디 true", (await as(null, "select public.username_available('newname') a")).rows[0].a === true);
ok("username_available: 있는 아이디 false(대소문자 무시, 로그인 전에도 호출)", (await as(null, "select public.username_available('ALICE') a")).rows[0].a === false);

// ── 프로필 ──
ok("anon은 프로필 조회 불가", !!(await as(null, "select * from profiles")).error || (await as(null, "select * from profiles")).rows.length === 0);
ok("로그인한 사람은 모든 프로필 조회", (await as(alice, "select id from profiles")).rows.length === 4);
ok("본인 프로필 수정 가능", (await as(alice, "update profiles set nickname='Alice', bio='hi' where id=$1", [alice])).count === 1);
ok("남의 프로필 수정은 0행", (await as(alice, "update profiles set nickname='hacked' where id=$1", [bob])).count === 0);
r = await as(alice, "update profiles set username='alice2' where id=$1", [alice]);
ok("정한 아이디는 바꿀 수 없음", !!r.error, r.message);
ok("구글 가입자가 아이디를 처음 정함", (await as(carol, "update profiles set username='carol' where id=$1", [carol])).count === 1);
r = await as(carol, "update profiles set username='bob_x' where id=$1", [carol]);
ok("아이디를 한 번 정하면 못 바꿈", !!r.error);
const dave = await signup("dave@gmail.com");
r = await as(dave, "update profiles set username='alice' where id=$1", [dave]);
ok("이미 있는 아이디는 정할 수 없음(unique)", r.error === "23505", r.error);
r = await as(dave, "update profiles set avatar_url='javascript:alert(1)' where id=$1", [dave]);
ok("javascript: 같은 프로필 사진 주소는 거부", r.error === "23514", r.error);
ok("http(로컬 개발) 사진 주소는 허용", (await as(dave, "update profiles set avatar_url='http://localhost:54321/a.jpg' where id=$1", [dave])).count === 1);
r = await as(dave, "update profiles set bio=repeat('a',201) where id=$1", [dave]);
ok("소개글 200자 초과 거부", r.error === "23514", r.error);
r = await as(alice, "insert into profiles (id, username) values (gen_random_uuid(), 'fake_user')");
ok("프로필을 직접 만들 수 없음", !!r.error, r.message);
r = await as(alice, "delete from profiles where id=$1", [alice]);
ok("프로필을 직접 지울 수 없음", r.count === 0, String(r.count));

// ── 친구 ──
ok("친구 요청 보내기", (await as(alice, "insert into friendships (requester, addressee) values ($1,$2)", [alice, bob])).count === 1);
r = await as(alice, "insert into friendships (requester, addressee) values ($1,$2)", [bob, carol]);
ok("남의 이름으로 요청 불가", !!r.error, r.message);
r = await as(alice, "insert into friendships (requester, addressee) values ($1,$1)", [alice]);
ok("자기 자신에게 요청 불가", r.error === "23514", r.error);
r = await as(alice, "insert into friendships (requester, addressee, status) values ($1,$2,'accepted')", [alice, dave]);
ok("요청과 동시에 '수락' 상태로 만들 수 없음", !!r.error, r.message);
r = await as(bob, "insert into friendships (requester, addressee) values ($1,$2)", [bob, alice]);
ok("이미 요청이 있는 사이에 반대 방향 요청 불가", r.error === "23505", r.error);
ok("보낸 사람은 스스로 수락 못 함", (await as(alice, "update friendships set status='accepted' where requester=$1 and addressee=$2", [alice, bob])).count === 0);
ok("제3자는 요청이 보이지 않음", (await as(carol, "select * from friendships")).rows.length === 0);
ok("당사자 둘은 요청이 보임", (await as(bob, "select * from friendships")).rows.length === 1 && (await as(alice, "select * from friendships")).rows.length === 1);
ok("받은 사람이 수락", (await as(bob, "update friendships set status='accepted' where requester=$1 and addressee=$2", [alice, bob])).count === 1);
r = await as(bob, "update friendships set requester=$1 where addressee=$2", [carol, bob]);
ok("관계 당사자를 바꿀 수 없음", !!r.error || r.count === 0, r.message ?? "0 rows");
ok("제3자는 친구 관계를 지울 수 없음", (await as(carol, "delete from friendships")).count === 0);
ok("친구 끊기(당사자)", (await as(bob, "delete from friendships where requester=$1 and addressee=$2", [alice, bob])).count === 1);

// ── 팔로우 ──
ok("공개 계정은 바로 승인", (await as(alice, "insert into follows (follower, following) values ($1,$2) returning status", [alice, bob])).rows[0].status === "accepted");
await as(carol, "update profiles set is_private=true where id=$1", [carol]);
ok("비공개 계정은 승인 대기", (await as(alice, "insert into follows (follower, following) values ($1,$2) returning status", [alice, carol])).rows[0].status === "pending");
ok("클라이언트가 'accepted'를 보내도 서버가 대기로 바꿈", (await as(bob, "insert into follows (follower, following, status) values ($1,$2,'accepted') returning status", [bob, carol])).rows[0].status === "pending");
r = await as(alice, "insert into follows (follower, following) values ($1,$2)", [bob, alice]);
ok("남의 이름으로 팔로우 불가", !!r.error, r.message);
ok("본인은 대기 요청을 스스로 승인 못 함", (await as(alice, "update follows set status='accepted' where follower=$1 and following=$2", [alice, carol])).count === 0);
ok("제3자는 대기 요청을 볼 수 없음", (await as(dave, "select * from follows where following=$1", [carol])).rows.length === 0);
ok("받는 사람은 대기 요청을 봄", (await as(carol, "select * from follows where following=$1 and status='pending'", [carol])).rows.length === 2);
ok("받는 사람이 승인", (await as(carol, "update follows set status='accepted' where follower=$1 and following=$2", [alice, carol])).count === 1);
ok("승인된 팔로우는 누구나 셀 수 있음(팔로워 수)", (await as(dave, "select count(*)::int c from follows where following=$1", [carol])).rows[0].c === 1);
await as(dave, "insert into follows (follower, following) values ($1,$2)", [dave, carol]); // carol은 비공개 → 대기
r = await as(carol, "update follows set follower=$1 where follower=$2 and following=$3", [alice, dave, carol]);
ok("팔로우 당사자를 바꾸려 하면 오류(대기 요청이 있는 상태에서)", !!r.error && /cannot be changed/.test(r.message), r.message);
r = await as(carol, "update follows set status='accepted', following=$1 where follower=$2", [dave, dave]);
ok("승인하면서 받는 사람을 바꾸려 해도 오류", !!r.error, r.message);
await as(dave, "delete from follows where follower=$1 and following=$2", [dave, carol]);
await as(carol, "update profiles set is_private=false where id=$1", [carol]);
ok("비공개→공개로 바꾸면 대기 요청이 자동 승인", (await as(carol, "select count(*)::int c from follows where following=$1 and status='accepted'", [carol])).rows[0].c === 2);
ok("언팔로우", (await as(alice, "delete from follows where follower=$1 and following=$2", [alice, bob])).count === 1);
ok("제3자는 남의 팔로우를 지울 수 없음", (await as(dave, "delete from follows")).count === 0);

// ── 프로필 사진 저장소 ──
ok("내 폴더에 업로드 가능", (await as(alice, "insert into storage.objects (bucket_id, name) values ('avatars', $1)", [`${alice}/a.jpg`])).count === 1);
r = await as(alice, "insert into storage.objects (bucket_id, name) values ('avatars', $1)", [`${bob}/a.jpg`]);
ok("남의 폴더에는 업로드 불가", !!r.error, r.message);
r = await as(alice, "insert into storage.objects (bucket_id, name) values ('other', $1)", [`${alice}/a.jpg`]);
ok("다른 버킷에는 정책이 없어 업로드 불가", !!r.error, r.message);
ok("누구나 사진 조회(공개 버킷)", (await as(null, "select * from storage.objects where bucket_id='avatars'")).rows.length === 1);
ok("남이 내 사진을 지울 수 없음", (await as(bob, "delete from storage.objects where bucket_id='avatars'")).count === 0);
ok("내 사진은 내가 지울 수 있음", (await as(alice, "delete from storage.objects where bucket_id='avatars'")).count === 1);

// ── 게시물(내 피드) ──
const post = (uid, vis = "private", cap = "", path) => as(uid, "insert into posts (author, image_path, caption, visibility) values ($1,$2,$3,$4) returning id", [uid, path ?? `${uid}/${Math.random()}.jpg`, cap, vis]);
const p1 = (await post(alice, "public", "첫 글")).rows[0].id;
const p2 = (await post(alice, "friends")).rows[0].id;
const p3 = (await post(alice, "private")).rows[0].id;
ok("내 게시물 올리기, 새 게시물이 맨 앞", (await as(alice, "select id from posts order by sort_order, created_at desc")).rows.map((x) => x.id).join() === [p3, p2, p1].join());
ok("공개 범위를 안 정하면 거부", !!(await post(alice, "everyone")).error);
ok("남의 폴더 경로로는 올릴 수 없음", !!(await post(alice, "public", "", `${bob}/x.jpg`)).error);
ok("남의 이름으로 올릴 수 없음", !!(await as(alice, "insert into posts (author, image_path, visibility) values ($1,$2,'public')", [bob, `${bob}/x.jpg`])).error);
ok("본문 500자 초과 거부", !!(await post(alice, "public", "가".repeat(501))).error);
ok("로그인하지 않은 사람은 게시물을 읽을 수 없음", (await as(null, "select * from posts")).rows.length === 0);
const bp = (await post(bob, "public")).rows[0].id;
ok("남의 게시물 순서는 건드릴 수 없음", (await as(alice, "update posts set sort_order=99 where id=$1", [bp])).count === 0);
ok("순서 외 항목(본문)은 수정 불가", (await as(alice, "update posts set caption='x' where id=$1", [p1])).error !== undefined);
ok("남은 내 게시물의 공개 범위를 바꿀 수 없음", (await as(bob, "update posts set visibility='public' where id=$1", [p2])).count === 0);
ok("남의 게시물은 삭제할 수 없음", (await as(alice, "delete from posts where id=$1", [bp])).count === 0);
ok("posts 버킷은 비공개", (await admin.query("select public from storage.buckets where id='posts'")).rows[0].public === false);
ok("내 폴더에 게시물 이미지 업로드", (await as(alice, "insert into storage.objects (bucket_id, name) values ('posts', $1)", [`${alice}/a.jpg`])).count === 1);
ok("남의 폴더에는 업로드 불가", !!(await as(alice, "insert into storage.objects (bucket_id, name) values ('posts', $1)", [`${bob}/a.jpg`])).error);
ok("본인 이미지는 읽을 수 있고, 게시물이 없는 이미지는 남이 못 읽음", (await as(alice, "select * from storage.objects where bucket_id='posts'")).rows.length === 1 && (await as(bob, "select * from storage.objects where bucket_id='posts'")).rows.length === 0 && (await as(null, "select * from storage.objects where bucket_id='posts'")).rows.length === 0);

// ── 다른 사람의 공개 게시물 열람 ──
const names = async (uid) => (await as(uid, "select id from posts")).rows.map((x) => x.id);
ok("다른 사용자는 공개 계정의 공개 게시물(p1)을 볼 수 있음", (await names(bob)).includes(p1));
ok("다른 사용자는 친구공개·비공개 게시물은 볼 수 없음", !(await names(bob)).includes(p2) && !(await names(bob)).includes(p3));
ok("로그인하지 않으면 공개 게시물도 볼 수 없음(비로그인 열람은 미정)", (await as(null, "select * from posts")).rows.length === 0);
await as(alice, "update profiles set is_private=true where id=$1", [alice]);
ok("전체 공개 글은 옛 계정 비공개 값과 상관없이 누구에게나 보임(계정 공개 설정은 더 쓰지 않음)", (await names(bob)).includes(p1));
ok("옛 계정 비공개 값이 남아 있어도 본인은 자기 게시물을 모두 봄", (await as(alice, "select id from posts where author=$1", [alice])).rows.length === 3);
await as(alice, "update profiles set is_private=false where id=$1", [alice]);
ok("남의 공개 게시물이라도 순서·내용은 못 바꿈", (await as(bob, "update posts set sort_order=77 where id=$1", [p1])).count === 0);
ok("공개 게시물의 이미지 파일을 다른 사용자가 읽을 수 있음", await (async () => {
  const path = `${alice}/pub.jpg`;
  await admin.query("insert into storage.objects (bucket_id, name) values ('posts', $1)", [path]);
  await admin.query("insert into posts (author, image_path, visibility) values ($1,$2,'public')", [alice, path]);
  return (await as(bob, "select * from storage.objects where bucket_id='posts' and name=$1", [path])).rows.length === 1;
})());
ok("친구공개 게시물의 이미지 파일은 다른 사용자가 못 읽음", await (async () => {
  const path = `${alice}/fr.jpg`;
  await admin.query("insert into storage.objects (bucket_id, name) values ('posts', $1)", [path]);
  await admin.query("insert into posts (author, image_path, visibility) values ($1,$2,'friends')", [alice, path]);
  return (await as(bob, "select * from storage.objects where bucket_id='posts' and name=$1", [path])).rows.length === 0;
})());
ok("로그인하지 않으면 이미지 파일도 못 읽음", (await as(null, "select * from storage.objects where bucket_id='posts'")).rows.length === 0);

// ── 친구공개 게시물: 수락한 친구만 ──
// alice(p2=친구공개, p3=비공개) 와 bob/carol/dave 의 친구 관계로 확인한다.
await admin.query("delete from friendships where requester in ($1,$2) or addressee in ($1,$2)", [alice, bob]);
ok("친구가 아니면 친구공개 게시물이 안 보임", !(await names(bob)).includes(p2));
await as(bob, "insert into friendships (requester, addressee) values ($1,$2)", [bob, alice]);
ok("친구 요청만 보낸 상태(수락 전)에서는 안 보임", !(await names(bob)).includes(p2));
await as(alice, "update friendships set status='accepted' where requester=$1 and addressee=$2", [bob, alice]);
ok("수락한 친구는 친구공개 게시물을 봄", (await names(bob)).includes(p2));
ok("수락한 친구도 비공개 게시물은 못 봄", !(await names(bob)).includes(p3));
ok("친구가 아닌 사람(carol)은 여전히 못 봄", !(await names(carol)).includes(p2));
ok("친구공개 게시물에는 친구가 좋아요를 달 수 있음(읽을 수 있는 게시물)", (await as(bob, "insert into post_likes (post_id, user_id) values ($1,$2)", [p2, bob])).count === 1);
await as(bob, "delete from post_likes where user_id=$1 and post_id=$2", [bob, p2]);
ok("친구의 이미지 파일: 친구공개 게시물의 이미지를 친구가 읽음", await (async () => {
  const path = `${alice}/fr2.jpg`;
  await admin.query("insert into storage.objects (bucket_id, name) values ('posts', $1)", [path]);
  await admin.query("insert into posts (author, image_path, visibility) values ($1,$2,'friends')", [alice, path]);
  return (await as(bob, "select * from storage.objects where bucket_id='posts' and name=$1", [path])).rows.length === 1
    && (await as(carol, "select * from storage.objects where bucket_id='posts' and name=$1", [path])).rows.length === 0;
})());
await as(alice, "update profiles set is_private=true where id=$1", [alice]);
ok("친구만 글은 친구가 봄", (await names(bob)).includes(p2));
ok("전체 공개 글은 친구에게도 보임", (await names(bob)).includes(p1));
ok("나만 보기 글은 친구에게도 안 보임", !(await names(bob)).includes(p3));
await as(alice, "update profiles set is_private=false where id=$1", [alice]);
await as(alice, "delete from friendships where requester=$1 and addressee=$2", [bob, alice]);
ok("친구를 끊으면 다시 안 보임", !(await names(bob)).includes(p2));
ok("로그인하지 않으면 친구공개도 안 보임", (await as(null, "select * from posts")).rows.length === 0);

// ── 친구 수 ──
ok("친구 수는 수락된 친구만 센다", (await as(bob, "select friend_count($1) as n", [alice])).rows[0].n === 0);

// ── 좋아요 ──
ok("내 게시물에 좋아요", (await as(alice, "insert into post_likes (post_id, user_id) values ($1,$2)", [p1, alice])).count === 1);
ok("같은 게시물에 좋아요 두 번은 거부(중복)", !!(await as(alice, "insert into post_likes (post_id, user_id) values ($1,$2)", [p1, alice])).error);
ok("남의 이름으로 좋아요 불가", !!(await as(alice, "insert into post_likes (post_id, user_id) values ($1,$2)", [p2, bob])).error);
const bpPriv = (await post(bob, "friends")).rows[0].id; // bob의 친구공개 게시물: alice는 읽을 수 없다
ok("읽을 수 없는 게시물(남의 친구공개)에는 좋아요 불가", !!(await as(alice, "insert into post_likes (post_id, user_id) values ($1,$2)", [bpPriv, alice])).error);
ok("읽을 수 없는 게시물(친구공개)의 좋아요는 보이지 않음", (await as(bob, "select * from post_likes where post_id=$1", [p2])).rows.length === 0 && (await as(null, "select * from post_likes")).rows.length === 0);
ok("내 좋아요 조회", (await as(alice, "select * from post_likes where post_id=$1", [p1])).rows.length === 1);
ok("남이 내 좋아요를 취소할 수 없음", (await as(bob, "delete from post_likes")).count === 0);
ok("좋아요 취소", (await as(alice, "delete from post_likes where post_id=$1 and user_id=$2", [p1, alice])).count === 1);

// ── 댓글 ──
const cm = (uid, post, body) => as(uid, "insert into post_comments (post_id, user_id, content) values ($1,$2,$3) returning id", [post, uid, body]);
const c1 = (await cm(alice, p1, "첫 댓글")).rows[0].id;
ok("내 게시물에 댓글 작성", !!c1);
ok("빈 댓글·공백만 있는 댓글은 거부", !!(await cm(alice, p1, "   ")).error);
ok("300자 댓글은 허용", !(await cm(alice, p1, "가".repeat(300))).error);
ok("300자 초과 댓글 거부", !!(await cm(alice, p1, "가".repeat(301))).error);
ok("남의 이름으로 댓글 불가", !!(await as(alice, "insert into post_comments (post_id, user_id, content) values ($1,$2,'x')", [p1, bob])).error);
ok("읽을 수 없는 게시물(남의 친구공개)에는 댓글 불가", !!(await cm(alice, bpPriv, "x")).error);
const c2 = (await cm(alice, p2, "친구공개 글의 댓글")).rows[0].id;
ok("읽을 수 없는 게시물(친구공개)의 댓글은 남에게 보이지 않음", (await as(bob, "select * from post_comments where post_id=$1", [p2])).rows.length === 0 && (await as(null, "select * from post_comments")).rows.length === 0);
ok("공개 게시물의 댓글은 다른 사용자에게 보임", (await as(bob, "select * from post_comments where post_id=$1", [p1])).rows.length === 2);
ok("댓글 조회", (await as(alice, "select * from post_comments where post_id=$1", [p1])).rows.length === 2);
r = await as(alice, "update post_comments set content='고친 댓글' where id=$1 returning content, updated_at, created_at", [c1]);
ok("내 댓글 수정, updated_at 갱신", r.rows?.[0]?.content === "고친 댓글" && r.rows[0].updated_at >= r.rows[0].created_at);
ok("수정할 때 빈 내용은 거부", !!(await as(alice, "update post_comments set content=' ' where id=$1", [c1])).error);
ok("남의 댓글은 수정할 수 없음", (await as(bob, "update post_comments set content='해킹' where id=$1", [c1])).count === 0);
ok("댓글 작성자·게시물은 바꿀 수 없음", !!(await as(alice, "update post_comments set post_id=$2 where id=$1", [c1, p2])).error);
ok("남의 댓글은 삭제할 수 없음", (await as(bob, "delete from post_comments where id=$1", [c1])).count === 0);
ok("내 댓글 삭제(행이 완전히 지워짐)", (await as(alice, "delete from post_comments where id=$1", [c1])).count === 1 && (await admin.query("select 1 from post_comments where id=$1", [c1])).rows.length === 0);
ok("게시물을 지우면 댓글도 함께 지워짐", (await admin.query("delete from posts where id=$1", [p2])).rowCount === 1 && (await admin.query("select 1 from post_comments where id=$1", [c2])).rows.length === 0);

// ── 게시물 삭제 ──
const pd = (await post(alice, "public")).rows[0].id;
const cd = (await cm(alice, pd, "지워질 댓글")).rows[0].id;
await as(alice, "insert into post_likes (post_id, user_id) values ($1,$2)", [pd, alice]);
await admin.query("insert into storage.objects (bucket_id, name) values ('posts', $1)", [`${alice}/del.jpg`]);
ok("남이 내 게시물을 지울 수 없음", (await as(bob, "delete from posts where id=$1", [pd])).count === 0);
ok("내 게시물 삭제", (await as(alice, "delete from posts where id=$1", [pd])).count === 1);
ok("삭제하면 댓글·좋아요도 지워짐", (await admin.query("select 1 from post_comments where id=$1", [cd])).rows.length === 0 && (await admin.query("select 1 from post_likes where post_id=$1", [pd])).rows.length === 0);
ok("남의 이미지 파일은 지울 수 없음", (await as(bob, "delete from storage.objects where bucket_id='posts' and name=$1", [`${alice}/del.jpg`])).count === 0);
ok("내 이미지 파일 삭제", (await as(alice, "delete from storage.objects where bucket_id='posts' and name=$1", [`${alice}/del.jpg`])).count === 1);

// ── 친구끼리 사진 주고받기 ──
const u1 = await signup("sender1@id.dual-camera.example");
const u2 = await signup("friend2@id.dual-camera.example");
const u3 = await signup("outsider3@id.dual-camera.example");
await as(u1, "insert into friendships (requester, addressee) values ($1,$2)", [u1, u2]);
const msg = (uid, from, to, path, replyTo = null, id = null) =>
  as(uid, "insert into photo_messages (id, sender, recipient, image_path, reply_to) values (coalesce($5::uuid, gen_random_uuid()),$1,$2,$3,$4) returning id, created_at, read_at", [from, to, path, replyTo, id]);
const upload = (uid, path) => as(uid, "insert into storage.objects (bucket_id, name) values ('exchange', $1)", [path]);
const fileOf = (uid, path) => as(uid, "select name from storage.objects where bucket_id='exchange' and name=$1", [path]);
const p12 = `${u1}/${u2}/one.jpg`;
ok("사진: 요청만 보낸 사이(수락 전)에는 올릴 수 없음", !!(await upload(u1, p12)).error);
ok("사진: 수락 전에는 보낼 수 없음", !!(await msg(u1, u1, u2, p12)).error);
await as(u2, "update friendships set status='accepted' where requester=$1 and addressee=$2", [u1, u2]);
ok("사진: 친구 폴더에 파일 올리기", !(await upload(u1, p12)).error);
ok("사진: 메시지가 생기기 전에는 아무도 파일을 읽을 수 없음", (await fileOf(u2, p12)).rows.length === 0 && (await fileOf(u3, p12)).rows.length === 0);
const m1r = await msg(u1, u1, u2, p12);
const m1 = m1r.rows?.[0]?.id;
ok("사진: 친구에게 보내기(읽음은 비어 있음)", !!m1 && m1r.rows[0].read_at === null, m1r.message);
ok("사진: 받은 사람이 보고 파일도 읽음", (await as(u2, "select id from photo_messages")).rows.length === 1 && (await fileOf(u2, p12)).rows.length === 1);
ok("사진: 보낸 사람도 볼 수 있음", (await as(u1, "select id from photo_messages")).rows.length === 1 && (await fileOf(u1, p12)).rows.length === 1);
ok("사진: 제3자는 메시지를 볼 수 없음", (await as(u3, "select id from photo_messages")).rows.length === 0);
ok("사진: 제3자는 파일을 읽을 수 없음", (await fileOf(u3, p12)).rows.length === 0);
ok("사진: 로그인 전에는 볼 수 없음", ((await as(null, "select id from photo_messages")).rows ?? []).length === 0 && ((await fileOf(null, p12)).rows ?? []).length === 0);
ok("사진: 남의 이름으로 보낼 수 없음", !!(await msg(u3, u1, u2, `${u1}/${u2}/fake.jpg`)).error);
ok("사진: 친구가 아닌 사람에게 보낼 수 없음", !!(await msg(u1, u1, u3, `${u1}/${u3}/x.jpg`)).error);
ok("사진: 친구가 아닌 사람 폴더에 올릴 수 없음", !!(await upload(u1, `${u1}/${u3}/x.jpg`)).error);
ok("사진: 남의 폴더에 올릴 수 없음", !!(await upload(u2, `${u1}/${u2}/x.jpg`)).error);
ok("사진: 다른 사람 폴더의 파일을 내 메시지에 붙일 수 없음", !!(await msg(u2, u2, u1, p12)).error);
ok("사진: 받은 사람만 읽음 처리(보낸 사람은 0행)", (await as(u1, "update photo_messages set read_at=now() where id=$1", [m1])).count === 0);
ok("사진: 제3자는 읽음 처리 불가", (await as(u3, "update photo_messages set read_at=now() where id=$1", [m1])).count === 0);
ok("사진: 읽지 않은 개수 1", (await as(u2, "select count(*)::int n from photo_messages where recipient=$1 and read_at is null", [u2])).rows[0].n === 1);
ok("사진: 받은 사람이 읽음 처리", (await as(u2, "update photo_messages set read_at=now() where id=$1 and read_at is null", [m1])).count === 1);
ok("사진: 읽지 않은 개수 0", (await as(u2, "select count(*)::int n from photo_messages where recipient=$1 and read_at is null", [u2])).rows[0].n === 0);
await as(u2, "update photo_messages set read_at=null where id=$1", [m1]);
ok("사진: 읽음은 되돌릴 수 없음", (await admin.query("select read_at from photo_messages where id=$1", [m1])).rows[0].read_at !== null);
ok("사진: 읽음 말고는 바꿀 수 없음", !!(await as(u2, "update photo_messages set image_path=$2 where id=$1", [m1, `${u2}/${u1}/y.jpg`])).error);
const p21 = `${u2}/${u1}/two.jpg`;
await upload(u2, p21);
const m2 = await msg(u2, u2, u1, p21, m1);
ok("사진: 답장(답장 대상 연결)", !m2.error, m2.message);
await as(u1, "insert into friendships (requester, addressee) values ($1,$2)", [u1, u3]);
await as(u3, "update friendships set status='accepted' where requester=$1 and addressee=$2", [u1, u3]);
const p13 = `${u1}/${u3}/three.jpg`;
await upload(u1, p13);
ok("사진: 다른 대화의 사진을 답장 대상으로 붙일 수 없음", !!(await msg(u1, u1, u3, p13, m1)).error);
const fixed = "11111111-2222-4333-8444-555555555555";
await msg(u1, u1, u3, p13, null, fixed);
ok("사진: 같은 id로 다시 보내면 중복 저장되지 않음", (await msg(u1, u1, u3, p13, null, fixed)).error === "23505");
ok("사진: 삭제할 수 없음", (await as(u1, "delete from photo_messages where id=$1", [m1])).count === 0);
await as(u1, "delete from friendships where (requester=$1 and addressee=$2) or (requester=$2 and addressee=$1)", [u1, u2]);
ok("사진: 친구를 끊으면 둘 다 볼 수 없음", (await as(u2, "select id from photo_messages")).rows.length === 0 && (await as(u1, "select id from photo_messages where recipient=$1", [u2])).rows.length === 0);
ok("사진: 친구를 끊으면 파일도 읽을 수 없음", (await fileOf(u2, p12)).rows.length === 0 && (await fileOf(u1, p12)).rows.length === 0);

// ── 친구와 같이 찍기 ──
const h1 = await signup("duohost@id.dual-camera.example");
const g1 = await signup("duoguest@id.dual-camera.example");
const x1 = await signup("duoother@id.dual-camera.example");
await as(h1, "insert into friendships (requester, addressee) values ($1,$2)", [h1, g1]);
await as(g1, "update friendships set status='accepted' where requester=$1 and addressee=$2", [h1, g1]);
const rpc = async (uid, sql, params) => { const q = await as(uid, sql, params); return q.error ? q : { value: q.rows[0].v }; };
const invite = (uid, f) => rpc(uid, "select duo_invite($1) v", [f]);
const ping = (uid, sid, cam = "ok") => rpc(uid, "select duo_ping($1,$2) v", [sid, cam]);
ok("같이: 내부용 함수는 직접 부를 수 없음", (await as(x1, "select duo_is_friend($1,$2)", [h1, g1])).error === "42501" && (await as(x1, "select duo_lock(gen_random_uuid())")).error === "42501");
ok("같이: 친구가 아니면 초대 불가", !!(await invite(h1, x1)).error);
ok("같이: 로그인 전 초대 불가", !!(await invite(null, g1)).error);
const sid = (await invite(h1, g1)).value;
ok("같이: 초대 생성", !!sid);
ok("같이: 다시 눌러도 같은 초대(중복 없음)", (await invite(h1, g1)).value === sid && (await invite(g1, h1)).value === sid);
ok("같이: 참여자 둘은 보임", (await as(h1, "select id from duo_shoots")).rows.length === 1 && (await as(g1, "select id from duo_shoots")).rows.length === 1);
ok("같이: 제3자는 안 보임·조작 불가", (await as(x1, "select id from duo_shoots")).rows.length === 0 && !!(await ping(x1, sid)).error && !!(await rpc(x1, "select duo_cancel($1) v", [sid])).error);
ok("같이: 테이블을 직접 고칠 수 없음", (await as(h1, "update duo_shoots set status='accepted'")).count === 0 && !!(await as(h1, "insert into duo_shoots (host,guest,expires_at) values ($1,$2,now())", [h1, g1])).error);
ok("같이: 초대한 사람은 대신 수락 불가", !!(await rpc(h1, "select duo_respond($1,true) v", [sid])).error);
const ph = "aaaaaaaa-1111-4111-8111-111111111111", pg1 = "bbbbbbbb-1111-4111-8111-111111111111";
const put = (uid, bucket, name) => as(uid, "insert into storage.objects (bucket_id, name) values ($1,$2)", [bucket, name]);
ok("같이: 수락 전에는 원본을 올릴 수 없음", !!(await put(h1, "duo", `${sid}/${h1}/${ph}.jpg`)).error);
ok("같이: 초대받은 사람이 수락(재확인)", (await rpc(g1, "select duo_respond($1,true) v", [sid])).value === "accepted");
let st = (await ping(h1, sid, "ok")).value;
ok("같이: 접속·카메라 상태와 서버 시각", st.host_camera === "ok" && !!st.host_seen_at && !!st.now);
ok("같이: 카메라 문제를 상대가 알 수 있음", (await ping(g1, sid, "denied")).value.guest_camera === "denied" && (await ping(h1, sid)).value.guest_camera === "denied");
ok("같이: 사진이 모이기 전에는 위치 조절·확인 불가", !!(await rpc(h1, "select duo_adjust($1,0,0,1.5) v", [sid])).error && (await rpc(h1, "select duo_confirm($1,0) v", [sid])).value.host_ok === false);
ok("같이: 남의 폴더에 원본을 올릴 수 없음", !!(await put(g1, "duo", `${sid}/${h1}/x.jpg`)).error);
ok("같이: 제3자는 원본을 올릴 수 없음", !!(await put(x1, "duo", `${sid}/${x1}/x.jpg`)).error);
ok("같이: 파일 없이 확정 불가", !!(await rpc(h1, "select duo_submit($1,$2) v", [sid, ph])).error);
await put(h1, "duo", `${sid}/${h1}/${ph}.jpg`);
ok("같이: 내 사진 확정", (await rpc(h1, "select duo_submit($1,$2) v", [sid, ph])).value.host_photo?.endsWith(`${ph}.jpg`));
ok("같이: 확정은 한 번만(다시 불러도 그대로)", (await rpc(h1, "select duo_submit($1,$2) v", [sid, pg1])).value.host_photo?.endsWith(`${ph}.jpg`));
ok("같이: 참여자는 원본을 읽고 제3자는 못 읽음", (await as(g1, "select name from storage.objects where bucket_id='duo'")).rows.length === 1 && (await as(x1, "select name from storage.objects where bucket_id='duo'")).rows.length === 0);
const resultPath = `${h1}/${g1}/${sid}.jpg`;
ok("같이: 한 장만 확정되면 결과 저장 불가", !!(await rpc(h1, "select duo_finish($1,$2) v", [sid, resultPath])).error);
await put(g1, "duo", `${sid}/${g1}/${pg1}.jpg`);
await rpc(g1, "select duo_submit($1,$2) v", [sid, pg1]);
ok("같이: 올리지 않은 결과는 저장 불가", !!(await rpc(h1, "select duo_finish($1,$2) v", [sid, resultPath])).error);
await put(h1, "exchange", resultPath);
const adj = async (uid, x, y, z) => (await rpc(uid, "select duo_adjust($1,$2,$3,$4) v", [sid, x, y, z])).value;
const conf = async (uid, v) => (await rpc(uid, "select duo_confirm($1,$2) v", [sid, v])).value;
ok("같이: 둘 다 확인하기 전에는 저장 불가", !!(await rpc(h1, "select duo_finish($1,$2) v", [sid, resultPath])).error);
let a1 = await adj(h1, 0.5, -3, 9);
ok("같이: 내 컷만 바뀌고 범위를 벗어난 값은 잘림", a1.host_fit.x === 0.5 && a1.host_fit.y === -1 && a1.host_fit.zoom === 2 && a1.guest_fit.zoom === 1 && a1.fit_version === 1);
ok("같이: 한 사람 확인", (await conf(h1, 1)).host_ok === true);
ok("같이: 한 사람만 확인하면 저장 불가", !!(await rpc(h1, "select duo_finish($1,$2) v", [sid, resultPath])).error);
let a2 = await adj(g1, -0.2, 0, 1.2);
ok("같이: 친구가 위치를 바꾸면 확인을 다시 받음", a2.host_ok === false && a2.fit_version === 2);
ok("같이: 예전 버전 확인은 인정하지 않음", (await conf(h1, 1)).host_ok === false);
await conf(h1, 2); await conf(g1, 2);
ok("같이: 제3자는 결과 저장 불가", !!(await rpc(x1, "select duo_finish($1,$2) v", [sid, resultPath])).error);
ok("같이: 결과 저장", (await rpc(h1, "select duo_finish($1,$2) v", [sid, resultPath])).value === sid);
await put(g1, "exchange", `${g1}/${h1}/${sid}.jpg`);
await rpc(g1, "select duo_finish($1,$2) v", [sid, `${g1}/${h1}/${sid}.jpg`]);
await rpc(h1, "select duo_finish($1,$2) v", [sid, resultPath]);
ok("같이: 몇 번을 불러도 결과는 1장", (await admin.query("select count(*)::int n from photo_messages where id=$1", [sid])).rows[0].n === 1);
ok("같이: 두 사람 모두 결과를 보고 제3자는 못 봄", (await as(h1, "select id from photo_messages where id=$1", [sid])).rows.length === 1 && (await as(g1, "select id from photo_messages where id=$1", [sid])).rows.length === 1 && (await as(x1, "select id from photo_messages where id=$1", [sid])).rows.length === 0);
const s2 = (await invite(h1, g1)).value;
ok("같이: 끝난 뒤에는 새 초대", s2 !== sid);
ok("같이: 거절", (await rpc(g1, "select duo_respond($1,false) v", [s2])).value === "declined");
const s3 = (await invite(h1, g1)).value;
ok("같이: 취소", (await rpc(h1, "select duo_cancel($1) v", [s3])).value === "canceled" && (await rpc(g1, "select duo_respond($1,true) v", [s3])).value === "canceled");
const s4 = (await invite(h1, g1)).value;
await admin.query("update duo_shoots set expires_at = now() - interval '1 second' where id=$1", [s4]);
ok("같이: 만료된 초대는 수락할 수 없음", (await rpc(g1, "select duo_respond($1,true) v", [s4])).value === "expired" && (await ping(h1, s4)).value.status === "expired");
await as(h1, "delete from friendships where requester=$1 and addressee=$2", [h1, g1]);
ok("같이: 친구를 끊으면 보이지도 조작하지도 못함", (await as(g1, "select id from duo_shoots")).rows.length === 0 && !!(await ping(g1, sid)).error && (await as(g1, "select name from storage.objects where bucket_id='duo'")).rows.length === 0);

// ── 주고받기: 반쪽 사진 ──
const hs = await signup("halfsender@id.dual-camera.example");
const hr = await signup("halfrecv@id.dual-camera.example");
const hx = await signup("halfother@id.dual-camera.example");
await as(hs, "insert into friendships (requester, addressee) values ($1,$2)", [hs, hr]);
await as(hr, "update friendships set status='accepted' where requester=$1 and addressee=$2", [hs, hr]);
{
  const put = (uid, name) => as(uid, "insert into storage.objects (bucket_id, name) values ('half',$1)", [name]);
  const files = async (uid) => (await as(uid, "select name from storage.objects where bucket_id='half'")).rows.length;
  const send = (uid, sid, friend, p) => as(uid, "select half_send($1,$2,$3) v", [sid, friend, p]);
  const done = async (uid, sid, r, res) => { const q = await as(uid, "select half_complete($1,$2,$3) v", [sid, r, res]); return q.error ? q : { value: q.rows[0].v }; };
  const count = async (uid) => (await as(uid, "select id from half_shots")).rows.length;
  const s1 = "11111111-1111-4111-8111-111111111111", s2 = "22222222-2222-4222-8222-222222222222";
  const L = `${s1}/${hs}/l.jpg`, R = `${s1}/${hr}/r.jpg`, J = `${s1}/${hr}/j.jpg`;
  ok("반쪽: 파일 없이 보낼 수 없음", !!(await send(hs, s1, hr, L)).error);
  ok("반쪽: 남의 폴더에는 올릴 수 없음", !!(await put(hs, `${s1}/${hr}/x.jpg`)).error);
  ok("반쪽: 내 폴더에 올림", (await put(hs, L)).count === 1);
  ok("반쪽: 친구가 아니면 보낼 수 없음", !!(await send(hs, s1, hx, L)).error);
  ok("반쪽: 로그인 전에는 보낼 수 없음", !!(await send(null, s1, hr, L)).error);
  ok("반쪽: 보내기", !(await send(hs, s1, hr, L)).error);
  ok("반쪽: 다시 보내도 하나", !(await send(hs, s1, hr, L)).error && (await admin.query("select count(*)::int n from half_shots")).rows[0].n === 1);
  ok("반쪽: 남이 같은 번호를 가져갈 수 없음", !!(await send(hr, s1, hs, L)).error);
  const t = (await admin.query("select extract(epoch from expires_at - created_at)::int s from half_shots where id=$1", [s1])).rows[0].s;
  ok("반쪽: 만료는 접수 24시간 뒤", t === 86400);
  ok("반쪽: 참여자만 보임", (await count(hs)) === 1 && (await count(hr)) === 1 && (await count(hx)) === 0 && (await count(null)) === 0);
  ok("반쪽: 참여자만 파일을 읽음", (await files(hr)) === 1 && (await files(hx)) === 0 && (await files(null)) === 0);
  ok("반쪽: 테이블을 직접 고칠 수 없음", (await as(hr, "update half_shots set status='done', expires_at=now()+interval '9 days'")).count === 0);
  ok("반쪽: 친구 관계 확인 함수는 직접 부를 수 없음", (await as(hx, "select half_is_friend($1,$2)", [hs, hr])).error === "42501" && (await as(hx, "select half_can_see($1,$2) v", [hs, hr])).rows[0].v === false);
  const before = (await admin.query("select expires_at from half_shots where id=$1", [s1])).rows[0].expires_at.getTime();
  await as(hs, "select half_seen($1)", [s1]);
  ok("반쪽: 보낸 사람의 확인은 읽음이 아님", (await admin.query("select seen_at from half_shots where id=$1", [s1])).rows[0].seen_at === null);
  await as(hr, "select half_seen($1)", [s1]);
  const row = (await admin.query("select seen_at, expires_at from half_shots where id=$1", [s1])).rows[0];
  ok("반쪽: 읽음 처리해도 기간은 그대로", !!row.seen_at && row.expires_at.getTime() === before);
  ok("반쪽: 제3자는 올릴 수 없음", !!(await put(hx, `${s1}/${hx}/x.jpg`)).error);
  ok("반쪽: 받는 사람이 올림", (await put(hr, R)).count === 1 && (await put(hr, J)).count === 1);
  ok("반쪽: 확정 전의 오른쪽 컷은 상대에게 안 보임", (await files(hs)) === 1);
  ok("반쪽: 보낸 사람·제3자는 완성할 수 없음", !!(await done(hs, s1, R, J)).error && !!(await done(hx, s1, R, J)).error);
  ok("반쪽: 올리지 않은 파일로 완성할 수 없음", !!(await done(hr, s1, R, `${s1}/${hr}/none.jpg`)).error);
  ok("반쪽: 완성", (await done(hr, s1, R, J)).value === "done");
  ok("반쪽: 다시 불러도 처음 결과 그대로", (await done(hr, s1, J, R)).value === "done" && (await admin.query("select result_path p from half_shots where id=$1", [s1])).rows[0].p === J);
  ok("반쪽: 완성본은 두 사람만", (await files(hs)) === 3 && (await files(hr)) === 3 && (await files(hx)) === 0);
  await admin.query("update half_shots set expires_at = now() - interval '1 day' where id=$1", [s1]);
  ok("반쪽: 완성본은 만료되지 않음", (await count(hs)) === 1 && (await files(hs)) === 3);

  const L2 = `${s2}/${hs}/l.jpg`, R2 = `${s2}/${hr}/r.jpg`, J2 = `${s2}/${hr}/j.jpg`;
  await put(hs, L2); await send(hs, s2, hr, L2);
  await put(hr, R2); await put(hr, J2);
  await admin.query("update half_shots set expires_at = now() - interval '1 second' where id=$1", [s2]);
  ok("반쪽: 만료 뒤에는 올릴 수 없음", !!(await put(hr, `${s2}/${hr}/late.jpg`)).error);
  ok("반쪽: 만료 뒤에는 완성되지 않음", (await done(hr, s2, R2, J2)).value === "expired" && (await admin.query("select status from half_shots where id=$1", [s2])).rows[0].status === "waiting");
  await as(hs, "delete from friendships where requester=$1 and addressee=$2", [hs, hr]);
  ok("반쪽: 친구를 끊으면 보이지 않고 상대 사진을 읽을 수 없음", (await count(hr)) === 0 && (await as(hr, "select name from storage.objects where bucket_id='half' and name like $1", [`%/${hs}/%`])).rows.length === 0 && !!(await done(hr, s2, R2, J2)).error);
}

// ── 게시물 촬영 시각 ──
{
  const u = await signup("taken@id.dual-camera.example");
  const ins = await as(u, "insert into posts (author, image_path, visibility, taken_at) values ($1,$2,'friends',$3) returning id", [u, `${u}/t.jpg`, "2026-12-03T05:00:00Z"]);
  ok("촬영 시각과 함께 게시", ins.count === 1);
  ok("촬영 시각은 올린 뒤 바꿀 수 없음", !!(await as(u, "update posts set taken_at=now() where id=$1", [ins.rows[0].id])).error);
  ok("촬영 시각 없이도 게시(예전 방식)", (await as(u, "insert into posts (author, image_path, visibility) values ($1,$2,'friends')", [u, `${u}/n.jpg`])).count === 1);
  ok("순서 바꾸기는 그대로 가능", (await as(u, "update posts set sort_order=5 where id=$1", [ins.rows[0].id])).count === 1);
}

// ── 반쪽 사진의 배치 ──
{
  const a = await signup("layouta@id.dual-camera.example"), b2 = await signup("layoutb@id.dual-camera.example"), c = await signup("layoutc@id.dual-camera.example");
  await as(a, "insert into friendships (requester, addressee) values ($1,$2)", [a, b2]);
  await as(b2, "update friendships set status='accepted' where requester=$1 and addressee=$2", [a, b2]);
  const sid = "33333333-3333-4333-8333-333333333333", path = `${sid}/${a}/l.jpg`;
  await as(a, "insert into storage.objects (bucket_id, name) values ('half',$1)", [path]);
  const send = (uid, f, l) => as(uid, "select half_send_layout($1,$2,$3,$4)", [sid, f, path, l]);
  const layout = async () => (await admin.query("select layout from half_shots where id=$1", [sid])).rows[0]?.layout;
  ok("배치: 친구가 아니면 보낼 수 없음", !!(await send(a, c, "stack")).error && !!(await send(null, b2, "stack")).error);
  ok("배치: 위아래로 보내기", !(await send(a, b2, "stack")).error && (await layout()) === "stack");
  ok("배치: 다시 보내도 처음 배치 유지", !(await send(a, b2, "side")).error && (await layout()) === "stack");
  ok("배치: 받는 사람도 같은 배치를 읽음", (await as(b2, "select layout from half_shots where id=$1", [sid])).rows[0].layout === "stack");
  ok("배치: 직접 바꿀 수 없음", (await as(b2, "update half_shots set layout='side'")).count === 0);
  ok("배치: 예전 함수로 보낸 것은 좌우", (await admin.query("select count(*)::int n from half_shots where layout='side'")).rows[0].n > 0);
}

// ── 게시 뒤 공개 범위 바꾸기 ──
{
  const u = await signup("visowner@id.dual-camera.example"), o = await signup("visother@id.dual-camera.example");
  const id = (await as(u, "insert into posts (author, image_path, visibility) values ($1,$2,'public') returning id", [u, `${u}/v.jpg`])).rows[0].id;
  const vis = async () => (await admin.query("select visibility from posts where id=$1", [id])).rows[0].visibility;
  ok("공개 범위: 작성자가 바꿈", (await as(u, "update posts set visibility='private' where id=$1", [id])).count === 1 && (await vis()) === "private");
  ok("공개 범위: 바꾸면 남에게 바로 안 보임", (await as(o, "select id from posts where id=$1", [id])).rows.length === 0);
  ok("공개 범위: 남은 바꿀 수 없음", (await as(o, "update posts set visibility='public' where id=$1", [id])).count === 0 && (await as(null, "update posts set visibility='public' where id=$1", [id])).count === 0 && (await vis()) === "private");
  ok("공개 범위: 정해진 값만", !!(await as(u, "update posts set visibility='everyone' where id=$1", [id])).error);
  ok("공개 범위: 사진·메모는 여전히 못 바꿈", !!(await as(u, "update posts set caption='x' where id=$1", [id])).error && !!(await as(u, "update posts set image_path=$2 where id=$1", [id, `${u}/w.jpg`])).error);
}

// ── 편집됨 표시 ──
{
  const u = await signup("editowner@id.dual-camera.example");
  const e1 = (await as(u, "insert into posts (author, image_path, visibility, edited) values ($1,$2,'public',true) returning id", [u, `${u}/e1.jpg`])).rows[0].id;
  const e0 = (await as(u, "insert into posts (author, image_path, visibility) values ($1,$2,'public') returning id", [u, `${u}/e0.jpg`])).rows[0].id;
  const flag = async (id) => (await admin.query("select edited from posts where id=$1", [id])).rows[0].edited;
  ok("편집됨: 올릴 때 표시 가능, 기본은 false", (await flag(e1)) === true && (await flag(e0)) === false);
  ok("편집됨: 올린 뒤에는 작성자도 못 바꿈", !!(await as(u, "update posts set edited=false where id=$1", [e1])).error && (await flag(e1)) === true);
  ok("편집됨: 공개 범위는 여전히 바꿈", (await as(u, "update posts set visibility='private' where id=$1", [e1])).count === 1);
}

console.log(`\n${pass} passed, ${fail} failed`);
await admin.end();
await server.stop();
fs.rmSync(dir, { recursive: true, force: true });
process.exit(fail ? 1 : 0);
