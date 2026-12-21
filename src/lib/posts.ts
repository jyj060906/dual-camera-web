import { getSupabase } from "./supabase";

export type Visibility = "public" | "friends" | "private";
export const VISIBILITY_LABEL: Record<Visibility, string> = {
  public: "전체 공개",
  friends: "친구만",
  private: "나만 보기",
};
export const VISIBILITY_HINT: Record<Visibility, string> = {
  public: "앱을 쓰는 누구나 볼 수 있어요",
  friends: "나와 친구만 볼 수 있어요",
  private: "내 프로필에서 나만 볼 수 있어요",
};
// 새 게시물의 기본 공개 범위
export const DEFAULT_VISIBILITY: Visibility = "friends";
// 한 줄 메모는 공백을 포함해 20자까지. 완성된 한글 한 글자, 눈에 보이는 이모지 하나를 각각 1자로 센다.
// (DB는 500자까지 허용하므로, 이 제한은 화면과 게시 함수에서 지킨다.)
export const CAPTION_MAX = 20;

const segmenter = typeof Intl !== "undefined" && "Segmenter" in Intl ? new Intl.Segmenter(undefined, { granularity: "grapheme" }) : null;
function graphemes(text: string): string[] {
  const t = text.normalize("NFC"); // 풀어 쓴 자모(ㅎ+ㅏ+ㄴ)도 한 글자로 합친다
  return segmenter ? Array.from(segmenter.segment(t), (x) => x.segment) : Array.from(t);
}
export const captionLength = (text: string) => graphemes(text).length;
// 줄바꿈은 공백으로 바꾸고, 20자를 넘는 뒷부분을 자른다.
export function clampCaption(text: string): string {
  const one = text.replace(/[\r\n]+/g, " ");
  const g = graphemes(one);
  return g.length <= CAPTION_MAX ? one : g.slice(0, CAPTION_MAX).join("");
}

export type Post = {
  id: string;
  caption: string;
  visibility: Visibility;
  created_at: string;
  takenAt: string | null; // 사진을 찍은 시각. 예전 게시물은 없다(저장일로 대신한다).
  edited: boolean; // 에이전트가 사진을 고쳤으면 true("편집됨" 표시)
  imagePath: string; // 저장소 안의 파일 경로(게시물을 지울 때 파일도 함께 지운다)
  authorId: string;
  imageUrl: string; // 잠깐 쓰는 서명된 주소(게시물 이미지는 비공개 저장소에 있다)
  author?: PostAuthor; // 친구 피드처럼 여러 사람의 글을 섞어 보여 줄 때만 채운다
};

export type PostAuthor = { id: string; username: string | null; nickname: string; avatar_url: string | null };

const SIGNED_SECONDS = 60 * 60;

function must<T>(res: { data: T | null; error: { message: string } | null }): T {
  if (res.error) throw new Error(res.error.message);
  return res.data as T;
}

type Row = {
  id: string;
  caption: string;
  visibility: string;
  created_at: string;
  taken_at?: string | null;
  edited?: boolean | null;
  image_path: string;
  author?: string;
  profile?: unknown;
};

// 행들에 서명된 이미지 주소를 붙여 화면에서 쓰는 모양으로 바꾼다.
async function toPosts(rows: Row[]): Promise<Post[]> {
  if (rows.length === 0) return [];
  const signed = must(
    await getSupabase().storage.from("posts").createSignedUrls(
      rows.map((r) => r.image_path),
      SIGNED_SECONDS,
    ),
  );
  const urlByPath = new Map(signed.map((s) => [s.path, s.signedUrl]));
  return rows.map((r) => {
    const prof = (Array.isArray(r.profile) ? r.profile[0] : r.profile) as Omit<PostAuthor, "id"> | null | undefined;
    return {
      id: r.id,
      caption: r.caption,
      visibility: r.visibility as Visibility,
      created_at: r.created_at,
      takenAt: r.taken_at ?? null,
      edited: r.edited ?? false,
      imagePath: r.image_path,
      authorId: r.author ?? "",
      imageUrl: urlByPath.get(r.image_path) ?? "",
      author: r.author && prof ? { id: r.author, ...prof } : undefined,
    };
  });
}

const COLUMNS = "id, caption, visibility, created_at, image_path, author, profile:profiles!posts_author_fkey(username, nickname, avatar_url)";

// 촬영 시각 칸(taken_at)은 migrations/2026-12-16-post-taken-at.sql을 실행해야 생긴다. 실행 전에는 그 칸 없이 읽는다.
async function readPosts(run: (columns: string) => PromiseLike<{ data: unknown; error: { message: string; code?: string } | null }>): Promise<Row[]> {
  // 편집됨 칸(edited)은 migrations/2026-12-20-post-edited.sql을 실행해야 생긴다. 칸이 없으면 있는 것만 읽는다.
  let res = await run(`taken_at, edited, ${COLUMNS}`);
  const missing = (r: typeof res) => r.error && (r.error.code === "42703" || /taken_at|edited/.test(r.error.message));
  if (missing(res)) res = await run(`taken_at, ${COLUMNS}`);
  if (missing(res)) res = await run(COLUMNS);
  return must(res) as Row[];
}

// authorId 사용자의 게시물을 그 사람이 정한 순서대로 가져온다. 새 글은 맨 앞이다(기본 정렬은 확정 전의 임시 값).
// 반드시 author로 걸러야 한다: 다른 사람의 공개 게시물도 읽을 수 있게 되었기 때문에, 걸러내지 않으면 내 피드에 섞인다.
// 내 프로필이면 내 게시물 전부, 다른 사람이면 DB 규칙에 따라 볼 수 있는 것만 온다.
export async function listPostsBy(authorId: string): Promise<Post[]> {
  const rows = await readPosts((columns) =>
    getSupabase().from("posts").select(columns).eq("author", authorId).order("sort_order", { ascending: true }).order("created_at", { ascending: false }),
  );
  return toPosts(rows);
}

// 홈 피드: 내가 볼 수 있는 게시물을 최신순으로 가져온다. 게시물을 올리지 않아도 볼 수 있다.
// 누구 글이 보이는지는 DB 규칙이 정한다: 내 글, 친구의 글(전체 공개·친구만), 친구가 아닌 사람의 전체 공개 글.
// "나만 보기" 글은 내 프로필에서만 보이므로 홈에서는 뺀다.
export async function listHomeFeed(limit = 60): Promise<Post[]> {
  const rows = await readPosts((columns) =>
    getSupabase().from("posts").select(columns).neq("visibility", "private").order("created_at", { ascending: false }).limit(limit),
  );
  return toPosts(rows);
}

export async function createPost(
  userId: string,
  image: Blob,
  caption: string,
  visibility: Visibility,
  takenAt?: string | null,
  edited = false,
): Promise<void> {
  const sb = getSupabase();
  const path = `${userId}/${crypto.randomUUID()}.jpg`;
  const up = await sb.storage.from("posts").upload(path, image, { contentType: "image/jpeg" });
  if (up.error) throw new Error(up.error.message);
  const row: { author: string; image_path: string; caption: string; visibility: Visibility; taken_at?: string } = { author: userId, image_path: path, caption: clampCaption(caption).trim(), visibility };
  let ins = await sb.from("posts").insert({ ...row, ...(takenAt ? { taken_at: takenAt } : {}), ...(edited ? { edited: true } : {}) });
  // 촬영 시각·편집됨 칸이 아직 없는 DB에서는 그 값 없이 게시한다.
  if (ins.error && /edited/.test(ins.error.message)) ins = await sb.from("posts").insert(takenAt ? { ...row, taken_at: takenAt } : row);
  if (ins.error && takenAt && /taken_at/.test(ins.error.message)) ins = await sb.from("posts").insert(row);
  if (ins.error) {
    // 게시물 행이 없으면 이미지는 쓸 곳이 없어서 정리해 둔다(실패해도 무시).
    await sb.storage.from("posts").remove([path]).catch(() => undefined);
    throw new Error(ins.error.message);
  }
}

// 내 게시물을 지운다. 행을 먼저 지우고(댓글·좋아요는 DB가 함께 지운다), 이미지 파일도 지운다.
// 파일 삭제가 실패해도 게시물은 이미 지워진 상태이므로 오류로 보지 않는다.
export async function deletePost(post: Pick<Post, "id" | "imagePath">): Promise<void> {
  const sb = getSupabase();
  const res = await sb.from("posts").delete().eq("id", post.id).select("id");
  if (res.error) {
    console.error("[deletePost] 게시물 삭제 실패:", res.error);
    throw new Error(res.error.message);
  }
  if (!res.data?.length) {
    // 오류 없이 0행이면 삭제 정책(RLS)이 없거나 내 게시물이 아닌 경우다.
    console.error("[deletePost] 삭제된 행이 없어요. posts의 DELETE 정책을 확인하세요:", post.id);
    throw new Error("삭제할 수 없는 게시물이에요.");
  }
  const rm = await sb.storage.from("posts").remove([post.imagePath]).catch((e) => ({ data: null, error: e }));
  // 정책이 없으면 오류 없이 0개가 지워진다.
  if (rm.error || !rm.data?.length) console.error("[deletePost] 이미지 파일이 지워지지 않았어요. 버킷 DELETE 정책을 확인하세요:", rm.error);
}

// 올린 게시물의 공개 범위를 바꾼다(내 게시물만). migrations/2026-12-17-post-visibility.sql을 실행해야 한다.
export async function setPostVisibility(postId: string, visibility: Visibility): Promise<void> {
  const res = await getSupabase().from("posts").update({ visibility }).eq("id", postId).select("id");
  if (res.error) {
    if (res.error.code === "42501") throw new Error("공개 범위를 바꾸려면 서버 설정이 필요해요. supabase/migrations/2026-12-17-post-visibility.sql을 실행해 주세요.");
    throw new Error(res.error.message);
  }
  if (!res.data?.length) throw new Error("바꿀 수 없는 게시물이에요.");
}
