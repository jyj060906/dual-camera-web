"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useAuth } from "@/lib/auth";
import {
  acceptFriendRequest,
  friendLinks,
  listFriendRequests,
  listFriends,
  removeFriendship,
  REQUESTS_CHANGED,
  searchProfiles,
  sendFriendRequest,
  type FriendLink,
  type Person,
} from "@/lib/social";
import Avatar, { displayName } from "./Avatar";
import RequireLogin from "./RequireLogin";

// 친구 화면(시안 그대로): 아이디로 찾기 → 입력하면 바로 검색 결과, 비어 있으면 받은 요청과 내 친구.
// 친구 끊기·보낸 요청 취소는 그 사람의 프로필 화면에서 한다.

function PersonRow({ person, children }: { person: Person; children?: React.ReactNode }) {
  return (
    <li className="flex items-center gap-3 border-b py-2.5" style={{ borderColor: "var(--gray-line)" }}>
      <Link href={`/u/${person.username}`} className="flex min-w-0 flex-1 items-center gap-3">
        <Avatar person={person} size={44} />
        <span className="min-w-0 leading-[1.3]">
          <span className="block truncate text-[15px] font-bold">{displayName(person)}</span>
          <span className="block truncate text-xs" style={{ color: "var(--gray-text)" }}>
            @{person.username}
          </span>
        </span>
      </Link>
      {children}
    </li>
  );
}

const btn = "h-10 flex-none border px-3.5 text-sm font-bold disabled:opacity-50";
const btnFill = `${btn} bg-foreground text-background`;
const btnLine = `${btn} bg-transparent`;
const Heading = ({ children }: { children: React.ReactNode }) => (
  <h2 className="mb-1 mt-6 text-[13px] font-extrabold">{children}</h2>
);
const Note = ({ text }: { text: string }) => (
  <p className="py-3 text-sm" style={{ color: "var(--gray-text)" }}>
    {text}
  </p>
);
const ErrorText = ({ text }: { text: string | null }) =>
  text ? (
    <p role="alert" className="pt-2 text-sm text-red-500">
      {text}
    </p>
  ) : null;

function Inner({ me, username }: { me: string; username: string | null }) {
  const [term, setTerm] = useState("");
  const clean = term.trim().toLowerCase().replace(/[^a-z0-9_]/g, "");
  const [results, setResults] = useState<Person[] | null>(null);
  const [links, setLinks] = useState<Map<string, FriendLink>>(new Map());
  const [friends, setFriends] = useState<Person[] | null>(null);
  const [incoming, setIncoming] = useState<Person[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [acting, setActing] = useState<string | null>(null);
  const [version, setVersion] = useState(0);

  // 받은 요청과 내 친구 목록
  useEffect(() => {
    let cancelled = false;
    Promise.all([listFriends(me), listFriendRequests(me)])
      .then(([f, r]) => {
        if (cancelled) return;
        setFriends(f);
        setIncoming(r.incoming);
      })
      .catch((e) => !cancelled && setError(e instanceof Error ? e.message : "불러오지 못했어요."));
    return () => {
      cancelled = true;
    };
  }, [me, version]);

  // 입력하는 대로 아이디로 찾는다(잠깐 멈추면 검색).
  useEffect(() => {
    if (!clean) return;
    let cancelled = false;
    const t = setTimeout(() => {
      Promise.all([searchProfiles(clean, me), friendLinks(me)])
        .then(([found, l]) => {
          if (cancelled) return;
          setResults(found);
          setLinks(l);
        })
        .catch((e) => !cancelled && setError(e instanceof Error ? e.message : "찾지 못했어요."));
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [clean, me]);

  async function run(id: string, fn: () => Promise<unknown>, after: () => void) {
    setActing(id);
    setError(null);
    try {
      await fn();
      after();
      window.dispatchEvent(new Event(REQUESTS_CHANGED)); // 홈의 알림 점이 바로 바뀐다
    } catch (e) {
      setError(e instanceof Error ? e.message : "문제가 생겼어요.");
    } finally {
      setActing(null);
    }
  }
  const setLink = (id: string, next: FriendLink | null) =>
    setLinks((cur) => {
      const m = new Map(cur);
      if (next) m.set(id, next);
      else m.delete(id);
      return m;
    });

  function friendButton(p: Person) {
    const l = links.get(p.id);
    const off = acting === p.id;
    if (!l) {
      return (
        <button
          disabled={off}
          className={`${btnFill} min-w-[88px]`}
          aria-label={`${displayName(p)} 친구 추가`}
          onClick={() => run(p.id, () => sendFriendRequest(me, p.id), () => setLink(p.id, { status: "pending", outgoing: true }))}
        >
          친구 추가
        </button>
      );
    }
    if (l.status === "accepted") return <span className={`${btnLine} flex min-w-[88px] items-center justify-center`}>친구</span>;
    if (l.outgoing) {
      return (
        <button
          disabled={off}
          className={`${btnLine} min-w-[88px]`}
          aria-label="요청 보냄 (누르면 요청 취소)"
          onClick={() => run(p.id, () => removeFriendship(me, p.id), () => setLink(p.id, null))}
        >
          요청 보냄
        </button>
      );
    }
    return (
      <button
        disabled={off}
        className={`${btnFill} min-w-[88px]`}
        onClick={() => run(p.id, () => acceptFriendRequest(me, p.id), () => setLink(p.id, { status: "accepted", outgoing: false }))}
      >
        요청 수락
      </button>
    );
  }

  return (
    <div className="flex flex-col">
      <label htmlFor="friend-search" className="mb-1.5 block text-xs font-bold">
        아이디로 사람 찾기
      </label>
      <div className="flex h-11 items-center gap-2 border border-foreground px-3">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
          <circle cx="11" cy="11" r="6.5" />
          <path d="M16 16l4.5 4.5" />
        </svg>
        <input
          id="friend-search"
          value={term}
          onChange={(e) => setTerm(e.target.value.toLowerCase())}
          placeholder="아이디 입력"
          autoCapitalize="none"
          spellCheck={false}
          className="h-[42px] min-w-0 flex-1 border-0 bg-transparent text-base font-medium outline-none"
        />
      </div>
      <ErrorText text={error} />

      {clean ? (
        <>
          <Heading>검색 결과</Heading>
          {results && results.length === 0 && <Note text="찾는 사람이 없어요." />}
          <ul>
            {(results ?? []).map((p) => (
              <PersonRow key={p.id} person={p}>
                {friendButton(p)}
              </PersonRow>
            ))}
          </ul>
        </>
      ) : (
        <>
          {incoming.length > 0 && (
            <>
              <Heading>받은 요청 {incoming.length}</Heading>
              <ul>
                {incoming.map((p) => (
                  <PersonRow key={p.id} person={p}>
                    <button
                      disabled={acting === p.id}
                      className={btnFill}
                      onClick={() => run(p.id, () => acceptFriendRequest(me, p.id), () => setVersion((v) => v + 1))}
                    >
                      수락
                    </button>
                    <button
                      disabled={acting === p.id}
                      className={btnLine}
                      onClick={() => run(p.id, () => removeFriendship(me, p.id), () => setVersion((v) => v + 1))}
                    >
                      거절
                    </button>
                  </PersonRow>
                ))}
              </ul>
            </>
          )}
          <Heading>내 친구 {friends?.length ?? 0}</Heading>
          {!friends ? (
            <Note text="불러오는 중..." />
          ) : friends.length === 0 ? (
            <Note text="아직 친구가 없어요. 위에서 아이디로 찾아 보세요." />
          ) : (
            <ul>
              {friends.map((p) => (
                <PersonRow key={p.id} person={p} />
              ))}
            </ul>
          )}
          {username && <ShareProfile username={username} />}
        </>
      )}
    </div>
  );
}

function ShareProfile({ username }: { username: string }) {
  const [copied, setCopied] = useState(false);
  const url = typeof window === "undefined" ? "" : `${window.location.origin}/u/${username}`;

  async function share() {
    try {
      if (navigator.share) {
        await navigator.share({ title: "듀얼 카메라에서 친구가 돼요", url });
        return;
      }
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // 공유 창을 닫은 경우 등은 무시한다.
    }
  }

  return (
    <button onClick={share} className="mt-8 border px-3 py-2 text-left text-sm">
      <span className="block text-xs" style={{ color: "var(--gray-text)" }}>
        내 프로필 공유하기
      </span>
      <span className="block truncate font-bold">{copied ? "링크를 복사했어요" : `/u/${username}`}</span>
    </button>
  );
}

export default function FriendsView() {
  const { user, profile } = useAuth();
  return (
    <RequireLogin needUsername>{user && <Inner me={user.id} username={profile?.username ?? null} />}</RequireLogin>
  );
}
