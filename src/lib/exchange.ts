import { getSupabase } from "./supabase";

// 친구끼리 주고받는 사진. 누가 볼 수 있는지는 DB·저장소 규칙이 정한다(supabase/migrations/2026-12-16-photo-messages.sql).

export type PhotoMessage = {
  id: string;
  sender: string;
  recipient: string;
  imagePath: string;
  replyTo: string | null;
  createdAt: string;
  readAt: string | null;
  imageUrl: string; // 잠깐 쓰는 서명된 주소(비공개 저장소)
};

// 읽지 않은 사진 수가 바뀌었을 때 알림 점을 다시 세게 하는 신호
export const EXCHANGE_CHANGED = "exchange-changed";
const BUCKET = "exchange";
const SIGNED_SECONDS = 60 * 60;
const COLUMNS = "id, sender, recipient, image_path, reply_to, created_at, read_at";

export const SETUP_MESSAGE =
  "사진 주고받기용 서버 설정이 아직 없어요. Supabase SQL Editor에서 supabase/migrations/2026-12-16-photo-messages.sql을 실행해 주세요.";

type Err = { message: string; code?: string; statusCode?: string };
function fail(e: Err): never {
  // 테이블이나 저장소가 아직 만들어지지 않은 경우
  if (e.code === "PGRST205" || e.code === "42P01" || /bucket not found/i.test(e.message)) throw new Error(SETUP_MESSAGE);
  throw new Error(e.message);
}

type Row = { id: string; sender: string; recipient: string; image_path: string; reply_to: string | null; created_at: string; read_at: string | null };

async function toMessages(rows: Row[]): Promise<PhotoMessage[]> {
  if (rows.length === 0) return [];
  const signed = await getSupabase().storage.from(BUCKET).createSignedUrls(
    rows.map((r) => r.image_path),
    SIGNED_SECONDS,
  );
  if (signed.error) fail(signed.error);
  const urls = new Map((signed.data ?? []).map((s) => [s.path, s.signedUrl]));
  return rows.map((r) => ({
    id: r.id,
    sender: r.sender,
    recipient: r.recipient,
    imagePath: r.image_path,
    replyTo: r.reply_to,
    createdAt: r.created_at,
    readAt: r.read_at,
    imageUrl: urls.get(r.image_path) ?? "",
  }));
}

// 내가 주고받은 사진(최신순). 친구별 목록에 쓴다.
export async function listMyMessages(limit = 300): Promise<PhotoMessage[]> {
  const res = await getSupabase().from("photo_messages").select(COLUMNS).order("created_at", { ascending: false }).limit(limit);
  if (res.error) fail(res.error);
  return toMessages(res.data as Row[]);
}

// 한 친구와의 대화(오래된 것부터). 최근 200장까지.
export async function listConversation(me: string, friend: string): Promise<PhotoMessage[]> {
  const res = await getSupabase()
    .from("photo_messages")
    .select(COLUMNS)
    .or(`and(sender.eq.${me},recipient.eq.${friend}),and(sender.eq.${friend},recipient.eq.${me})`)
    .order("created_at", { ascending: false })
    .limit(200);
  if (res.error) fail(res.error);
  return toMessages((res.data as Row[]).reverse());
}

// id는 보내기 화면에서 한 번 만들어 다시 시도할 때도 같은 것을 쓴다. 그래서 응답만 놓친 경우에도 두 번 저장되지 않는다.
export async function sendPhoto(args: { id: string; me: string; friend: string; image: Blob; replyTo: string | null }): Promise<void> {
  const sb = getSupabase();
  const path = `${args.me}/${args.friend}/${args.id}.jpg`;
  const up = await sb.storage.from(BUCKET).upload(path, args.image, { contentType: "image/jpeg", upsert: false });
  if (up.error) {
    const e = up.error as Err;
    const exists = e.statusCode === "409" || /already exists|duplicate/i.test(e.message); // 지난 시도에서 파일은 올라간 경우
    if (!exists) fail(e);
  }
  const ins = await sb
    .from("photo_messages")
    .insert({ id: args.id, sender: args.me, recipient: args.friend, image_path: path, reply_to: args.replyTo });
  if (ins.error && ins.error.code !== "23505") {
    if (ins.error.code === "42501") throw new Error("이 친구에게는 보낼 수 없어요. 친구 관계를 확인해 주세요.");
    fail(ins.error);
  }
}

export async function markRead(me: string, ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const res = await getSupabase()
    .from("photo_messages")
    .update({ read_at: new Date().toISOString() })
    .in("id", ids)
    .eq("recipient", me)
    .is("read_at", null);
  if (res.error) fail(res.error);
  window.dispatchEvent(new Event(EXCHANGE_CHANGED));
}

export async function countUnread(me: string): Promise<number> {
  const res = await getSupabase()
    .from("photo_messages")
    .select("id", { count: "exact", head: true })
    .eq("recipient", me)
    .is("read_at", null);
  if (res.error) fail(res.error);
  return res.count ?? 0;
}

// ── 시각 표시 ──
export function agoLabel(iso: string, now: number): string {
  const mins = Math.floor((now - new Date(iso).getTime()) / 60000);
  if (mins < 1) return "방금";
  if (mins < 60) return `${mins}분 전`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}시간 전`;
  const days = Math.floor(hours / 24);
  if (days === 1) return "어제";
  if (days < 7) return `${days}일 전`;
  return dayLabel(iso, now);
}

export function dayLabel(iso: string, now: number): string {
  const d = new Date(iso);
  const t = new Date(now);
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(t) - day(d)) / 86_400_000);
  if (diff === 0) return "오늘";
  if (diff === 1) return "어제";
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}.${p(d.getMonth() + 1)}.${p(d.getDate())}`;
}

export function clockLabel(iso: string): string {
  return new Date(iso).toLocaleTimeString("ko-KR", { hour: "numeric", minute: "2-digit" });
}

// 답장 대상 사진 한 장(내가 볼 수 있는 것만 돌아온다).
export async function getMessage(id: string): Promise<PhotoMessage | null> {
  const res = await getSupabase().from("photo_messages").select(COLUMNS).eq("id", id).maybeSingle();
  if (res.error) fail(res.error);
  return res.data ? (await toMessages([res.data as Row]))[0] : null;
}

// 새 사진이 생기면 알려 준다(대화·목록 화면이 다시 불러온다). 돌려주는 함수로 끊는다.
export function onNewPhoto(cb: () => void): () => void {
  const sb = getSupabase();
  const onVisible = () => document.visibilityState === "visible" && cb();
  document.addEventListener("visibilitychange", onVisible);
  let channel: ReturnType<typeof sb.channel> | null = null;
  try {
    channel = sb
      .channel(`photo-new-${Math.random().toString(36).slice(2)}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "photo_messages" }, cb)
      .subscribe();
  } catch {
    channel = null;
  }
  return () => {
    document.removeEventListener("visibilitychange", onVisible);
    if (channel) void sb.removeChannel(channel);
  };
}
