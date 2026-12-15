import Link from "next/link";

// 로그인·프로필·친구·설정 화면의 공통 틀: 위쪽 줄에 뒤로가기(왼쪽)와 제목(가운데)
export default function PageShell({
  title,
  children,
  backHref = "/me",
  backLabel = "나",
  bodyClassName = "gap-4 px-4 pb-8 pt-7",
}: {
  title: string;
  children: React.ReactNode;
  backHref?: string;
  backLabel?: string;
  bodyClassName?: string;
}) {
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col">
      <header className="flex h-14 flex-none items-center justify-between border-b px-4">
        <Link href={backHref} aria-label={`${backLabel}(으)로 돌아가기`} className="flex min-h-11 w-[70px] items-center gap-1 text-[15px] font-bold">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M15 5l-7 7 7 7" />
          </svg>
          {backLabel}
        </Link>
        <h1 className="text-lg font-extrabold">{title}</h1>
        <span className="w-[70px]" aria-hidden />
      </header>
      <div className={`flex flex-1 flex-col ${bodyClassName}`}>{children}</div>
    </main>
  );
}
