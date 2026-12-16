import type { Fit } from "./duoImage";
import { getSupabase } from "./supabase";

// 친구와 같이 찍기. 상태를 바꾸는 일은 모두 DB 함수가 하고, 누가 볼 수 있는지도 DB·저장소 규칙이 정한다
// (supabase/migrations/2026-12-16-duo-shoot.sql).

export type DuoStatus = "invited" | "accepted" | "declined" | "canceled" | "expired" | "done";
export type DuoShoot = {
  id: string;
  host: string;
  guest: string;
  status: DuoStatus;
  created_at: string;
  expires_at: string;
  host_camera: string;
  guest_camera: string;
  host_seen_at: string | null;
  guest_seen_at: string | null;
  host_photo: string | null;
  guest_photo: string | null;
  host_fit: Fit;
  guest_fit: Fit;
  fit_version: number;
  host_ok: boolean;
  guest_ok: boolean;
  now?: string; // 서버 시각(duo_ping 응답)
};

export const DUO_CHANGED = "duo-changed";
export const DUO_SETUP_MESSAGE =
  "같이 찍기용 서버 설정이 아직 없어요. Supabase SQL Editor에서 supabase/migrations/2026-12-16-duo-shoot.sql을 실행해 주세요.";

type Err = { message: string; code?: string; statusCode?: string };
function fail(e: Err): never {
  if (["PGRST202", "PGRST205", "42P01", "42883"].includes(e.code ?? "") || /bucket not found/i.test(e.message)) throw new Error(DUO_SETUP_MESSAGE);
  if (e.code === "42501") throw new Error("친구끼리만 같이 찍을 수 있어요.");
  throw new Error(e.message);
}

async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const res = await getSupabase().rpc(fn, args);
  if (res.error) fail(res.error);
  return res.data as T;
}

export const inviteDuo = (friend: string) => rpc<string>("duo_invite", { friend });
export const respondDuo = (sid: string, accept: boolean) => rpc<DuoStatus>("duo_respond", { sid, accept });
export const cancelDuo = (sid: string) => rpc<DuoStatus>("duo_cancel", { sid });
export const pingDuo = (sid: string, camera: string) => rpc<DuoShoot>("duo_ping", { sid, camera });
export const adjustDuo = (sid: string, fit: Fit) => rpc<DuoShoot>("duo_adjust", { sid, x: fit.x, y: fit.y, zoom: fit.zoom });
export const confirmDuo = (sid: string, version: number) => rpc<DuoShoot>("duo_confirm", { sid, version });
export const submitDuo = (sid: string, photo: string) => rpc<DuoShoot>("duo_submit", { sid, photo });
export const finishDuo = (sid: string, path: string) => rpc<string>("duo_finish", { sid, path });

// 올리기. 지난 시도에서 파일은 올라간 경우("이미 있음")는 성공으로 본다.
async function put(bucket: string, path: string, blob: Blob) {
  const up = await getSupabase().storage.from(bucket).upload(path, blob, { contentType: "image/jpeg", upsert: false });
  if (up.error) {
    const e = up.error as Err;
    if (e.statusCode !== "409" && !/already exists|duplicate/i.test(e.message)) fail(e);
  }
}
export const uploadOriginal = (sid: string, me: string, photoId: string, blob: Blob) => put("duo", `${sid}/${me}/${photoId}.jpg`, blob);
export async function uploadResult(sid: string, me: string, other: string, blob: Blob): Promise<string> {
  const path = `${me}/${other}/${sid}.jpg`;
  await put("exchange", path, blob);
  return path;
}
export async function download(bucket: "duo" | "exchange", path: string): Promise<Blob> {
  const res = await getSupabase().storage.from(bucket).download(path);
  if (res.error) fail(res.error);
  return res.data as Blob;
}

// 내가 참여한 최근 촬영(초대 알림·이어서 하기·취소/만료 안내에 쓴다).
export async function listRecentDuos(): Promise<DuoShoot[]> {
  const since = new Date(Date.now() - 30 * 60_000).toISOString();
  const res = await getSupabase().from("duo_shoots").select("*").gte("created_at", since).order("created_at", { ascending: false }).limit(20);
  if (res.error) fail(res.error);
  return (res.data ?? []) as DuoShoot[];
}

// 주고받은 사진 중 같이 찍은 것의 id(사진 메시지 id = 촬영 id).
export async function duoIdsAmong(ids: string[]): Promise<Set<string>> {
  if (ids.length === 0) return new Set();
  const res = await getSupabase().from("duo_shoots").select("id").in("id", ids).eq("status", "done");
  return new Set(((res.data ?? []) as { id: string }[]).map((r) => r.id)); // 실패해도 표시만 빠진다
}

// 촬영 상태가 바뀌면 알려 준다. Realtime이 안 되는 환경을 위해 호출하는 쪽에서 주기적으로도 다시 읽는다.
export function onDuoChange(cb: () => void): () => void {
  const sb = getSupabase();
  window.addEventListener(DUO_CHANGED, cb);
  let channel: ReturnType<typeof sb.channel> | null = null;
  try {
    channel = sb
      .channel(`duo-${Math.random().toString(36).slice(2)}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "duo_shoots" }, cb)
      .subscribe();
  } catch {
    channel = null;
  }
  return () => {
    window.removeEventListener(DUO_CHANGED, cb);
    if (channel) void sb.removeChannel(channel);
  };
}
