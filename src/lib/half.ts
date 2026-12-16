import type { Layout } from "./halfImage";
import { getSupabase } from "./supabase";

// 주고받기(반쪽 사진). 누가 볼 수 있고 언제까지 이어 찍을 수 있는지는 DB·저장소 규칙이 정한다
// (supabase/migrations/2026-12-16-half-shots.sql).

export type HalfShot = {
  id: string;
  sender: string;
  recipient: string;
  left_path: string;
  right_path: string | null;
  result_path: string | null;
  status: "waiting" | "done";
  created_at: string;
  expires_at: string;
  seen_at: string | null;
  completed_at: string | null;
  layout?: Layout; // 배치 칸이 없는 예전 DB·항목은 좌우
};
export const layoutOf = (s: Pick<HalfShot, "layout">): Layout => (s.layout === "stack" ? "stack" : "side");

// 읽음·전송·완성으로 목록이나 알림 점이 바뀌었을 때의 신호
export const HALF_CHANGED = "half-changed";
const BUCKET = "half";
const COLUMNS = "id, sender, recipient, left_path, right_path, result_path, status, created_at, expires_at, seen_at, completed_at";

export const SETUP_MESSAGE =
  "주고받기용 서버 설정이 아직 없어요. Supabase SQL Editor에서 supabase/migrations/2026-12-16-half-shots.sql을 실행해 주세요.";

type Err = { message: string; code?: string; statusCode?: string };
function fail(e: Err): never {
  if (e.code === "PGRST205" || e.code === "PGRST202" || e.code === "42P01" || /bucket not found/i.test(e.message)) throw new Error(SETUP_MESSAGE);
  if (e.code === "42501" || /row-level security/i.test(e.message)) throw new Error("지금은 보낼 수 없어요. 친구 관계나 남은 시간을 확인해 주세요.");
  throw new Error(e.message);
}
const changed = () => window.dispatchEvent(new Event(HALF_CHANGED));

export type HalfState = "new" | "reply" | "sent" | "done" | "expired";
export function stateOf(s: HalfShot, me: string, now: number): HalfState {
  if (s.status === "done") return "done";
  if (new Date(s.expires_at).getTime() <= now) return "expired";
  if (s.sender === me) return "sent";
  return s.seen_at ? "reply" : "new";
}
export const STATE_LABEL: Record<HalfState, string> = {
  new: "새 반쪽 사진",
  reply: "내 반쪽 찍기",
  sent: "친구 차례 기다리는 중",
  done: "완성",
  expired: "기간 만료",
};

export function leftTime(expiresAt: string, now: number): string {
  const mins = Math.max(0, Math.ceil((new Date(expiresAt).getTime() - now) / 60000));
  return mins >= 60 ? `${Math.floor(mins / 60)}시간 ${mins % 60}분 남음` : `${mins}분 남음`;
}

// 서버 시각 - 기기 시각(ms). 남은 시간은 서버 시각으로 계산한다.
export async function serverOffset(): Promise<number> {
  const res = await getSupabase().rpc("half_now");
  if (res.error) fail(res.error);
  return new Date(res.data as string).getTime() - Date.now();
}

// 배치 칸(layout)은 migrations/2026-12-16-half-layout.sql을 실행해야 생긴다. 실행 전에는 그 칸 없이 읽는다.
type Result = { data: unknown; error: Err | null };
async function readShots(run: (columns: string) => PromiseLike<Result>): Promise<unknown> {
  let res = await run(`layout, ${COLUMNS}`);
  if (res.error && (res.error.code === "42703" || /layout/.test(res.error.message))) res = await run(COLUMNS);
  if (res.error) fail(res.error);
  return res.data;
}

export async function listShots(): Promise<HalfShot[]> {
  return (await readShots((c) => getSupabase().from("half_shots").select(c).order("created_at", { ascending: false }).limit(100))) as HalfShot[];
}

export async function getShot(id: string): Promise<HalfShot | null> {
  return ((await readShots((c) => getSupabase().from("half_shots").select(c).eq("id", id).maybeSingle())) as HalfShot | null) ?? null;
}

// 아직 확인하지 않았고 만료되지 않은 받은 반쪽의 수
export async function countNewHalves(me: string): Promise<number> {
  const now = new Date(Date.now() + (await serverOffset())).toISOString();
  const res = await getSupabase()
    .from("half_shots")
    .select("id", { count: "exact", head: true })
    .eq("recipient", me)
    .eq("status", "waiting")
    .is("seen_at", null)
    .gt("expires_at", now);
  if (res.error) fail(res.error);
  return res.count ?? 0;
}

// 목록·대화에 보여 줄 작은 사진 주소: 완성본, 없으면 왼쪽 컷. 촬영 번호 → 주소
export async function previewUrls(shots: HalfShot[]): Promise<Map<string, string>> {
  if (shots.length === 0) return new Map();
  const paths = shots.map((s) => s.result_path ?? s.left_path);
  const res = await getSupabase().storage.from(BUCKET).createSignedUrls(paths, 60 * 60);
  if (res.error) fail(res.error);
  const urls = new Map((res.data ?? []).map((u) => [u.path, u.signedUrl]));
  return new Map(shots.map((s, i) => [s.id, urls.get(paths[i]) ?? ""]));
}

export async function download(path: string): Promise<Blob> {
  const res = await getSupabase().storage.from(BUCKET).download(path);
  if (res.error) fail(res.error);
  return res.data;
}

// 같은 이름의 파일이 이미 있으면 지난 시도에서 올라간 것이다.
async function upload(path: string, image: Blob) {
  const up = await getSupabase().storage.from(BUCKET).upload(path, image, { contentType: "image/jpeg", upsert: false });
  if (!up.error) return;
  const e = up.error as Err;
  if (e.statusCode === "409" || /already exists|duplicate/i.test(e.message)) return;
  fail(e);
}

// sid·photoId는 확인 화면에서 만들어 다시 시도할 때도 같은 것을 쓴다. 그래서 응답만 놓쳐도 두 번 생기지 않는다.
export async function sendHalf(args: { sid: string; photoId: string; me: string; friend: string; image: Blob; layout: Layout }): Promise<void> {
  if (!(await getShot(args.sid))) {
    const path = `${args.sid}/${args.me}/${args.photoId}.jpg`;
    await upload(path, args.image);
    let res = await getSupabase().rpc("half_send_layout", { sid: args.sid, friend: args.friend, path, shot_layout: args.layout });
    if (res.error?.code === "PGRST202") {
      // 배치 저장 함수가 아직 없는 DB. 좌우는 예전 함수로 보낼 수 있고, 위아래는 설정이 필요하다.
      if (args.layout === "stack") throw new Error("위아래 배치는 서버 설정이 필요해요. supabase/migrations/2026-12-16-half-layout.sql을 실행해 주세요.");
      res = await getSupabase().rpc("half_send", { sid: args.sid, friend: args.friend, path });
    }
    if (res.error) fail(res.error);
  }
  changed();
}

// 두 번째 반쪽과 완성본을 올리고 확정한다. 만료됐으면 "expired"를 돌려준다.
export async function completeHalf(args: { sid: string; me: string; photoId: string; resultId: string; image: Blob; result: Blob }): Promise<"done" | "expired"> {
  const before = await getShot(args.sid);
  if (before?.status === "done") return "done";
  const prefix = `${args.sid}/${args.me}/`;
  const right = `${prefix}${args.photoId}.jpg`;
  const result = `${prefix}${args.resultId}.jpg`;
  try {
    await upload(right, args.image);
    await upload(result, args.result);
  } catch (e) {
    const now = Date.now() + (await serverOffset());
    if (before && new Date(before.expires_at).getTime() <= now) return "expired";
    throw e;
  }
  const res = await getSupabase().rpc("half_complete", { sid: args.sid, right_photo: right, result });
  if (res.error) fail(res.error);
  changed();
  return res.data as "done" | "expired";
}

export async function markSeen(sid: string): Promise<void> {
  const res = await getSupabase().rpc("half_seen", { sid });
  if (res.error) fail(res.error);
  changed();
}

// 주고받기에 바뀐 것이 있으면 알려 준다(Realtime, 화면에 돌아올 때, 내가 바꿨을 때). 돌려주는 함수로 끊는다.
export function onHalfChange(cb: () => void): () => void {
  const sb = getSupabase();
  const onVisible = () => document.visibilityState === "visible" && cb();
  document.addEventListener("visibilitychange", onVisible);
  window.addEventListener(HALF_CHANGED, cb);
  let channel: ReturnType<typeof sb.channel> | null = null;
  try {
    channel = sb
      .channel(`half-${Math.random().toString(36).slice(2)}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "half_shots" }, cb)
      .subscribe();
  } catch {
    channel = null;
  }
  return () => {
    document.removeEventListener("visibilitychange", onVisible);
    window.removeEventListener(HALF_CHANGED, cb);
    if (channel) void sb.removeChannel(channel);
  };
}
