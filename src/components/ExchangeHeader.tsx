import Link from "next/link";
import { ChevronLeftIcon } from "./icons";

export default function ExchangeHeader({ title, backHref, backLabel }: { title: string; backHref: string; backLabel: string }) {
  return (
    <header className="sticky top-0 z-10 flex h-14 flex-none items-center justify-between bg-background px-2">
      <Link href={backHref} aria-label={backLabel} className="flex h-11 w-11 items-center justify-center">
        <ChevronLeftIcon className="h-6 w-6" />
      </Link>
      <h1 className="min-w-0 truncate text-lg font-extrabold">{title}</h1>
      <span aria-hidden className="w-11" />
    </header>
  );
}
