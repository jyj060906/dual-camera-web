// 에이전트 판단 기록과 원본 사진 보관(기기 안). 기획서 2-3: 판단 기록, 원본 따로 저장.
// 기록은 localStorage, 원본 사진은 IndexedDB에 둔다. 최근 20건만 남긴다.
import type { Attempt, Issue } from "./agent";

export type Slot = "big" | "small";

export type AgentRecord = {
  id: string;
  at: string;
  /** 모든 시도에서 누가 골랐는지 */
  source: "claude" | "rules" | "none";
  attempts: Attempt[];
  /** 사용자가 마지막에 정한 것 */
  decisions: { what: string; choice: string }[];
  /** 에이전트가 사진을 바꿨는지(편집됨 표시를 붙이는지) */
  edited: boolean;
  retries: number;
  gaveUp: boolean;
  open: Issue[];
};

const KEY = "agent-log";
const KEEP = 20;
const DB = "dual-camera-originals";

export function readLog(): AgentRecord[] {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "[]") as AgentRecord[];
  } catch {
    return [];
  }
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore("originals");
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idb<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const req = run(db.transaction("originals", mode).objectStore("originals"));
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  } finally {
    db.close();
  }
}

/** 기록을 남기고 원본 사진(수정 전)을 따로 저장한다. 저장에 실패해도 게시 흐름은 막지 않는다. */
export async function saveRecord(rec: AgentRecord, originals: Record<Slot, string>): Promise<void> {
  const log = [rec, ...readLog()];
  const dropped = log.slice(KEEP);
  try {
    localStorage.setItem(KEY, JSON.stringify(log.slice(0, KEEP)));
  } catch (e) {
    console.warn("에이전트 기록 저장 실패", e);
  }
  try {
    const blobs = await Promise.all([fetch(originals.big).then((r) => r.blob()), fetch(originals.small).then((r) => r.blob())]);
    await idb("readwrite", (s) => s.put({ big: blobs[0], small: blobs[1] }, rec.id));
    for (const d of dropped) await idb("readwrite", (s) => s.delete(d.id));
  } catch (e) {
    console.warn("원본 보관 실패", e);
  }
}

export async function readOriginals(id: string): Promise<Record<Slot, Blob> | null> {
  try {
    return ((await idb("readonly", (s) => s.get(id))) as Record<Slot, Blob> | undefined) ?? null;
  } catch {
    return null;
  }
}
