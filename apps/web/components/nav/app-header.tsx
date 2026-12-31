"use client";

import { useRouter } from "next/navigation";
import { TopNav } from "./top-nav";
import { MarketSearch } from "@/components/trade/market-search";
import { NotificationBell } from "@/components/auth/notification-bell";
import { AccountMenu } from "@/components/auth/account-menu";
import { HeaderMoney } from "./header-money";

/**
 * The top bar for pages that are not the terminal: Cipher and the four places
 * on the left, search on the true centre, your account on the right. The same
 * three-column grid as the terminal's header (1fr / search / 1fr), so moving
 * between pages the search box does not jump. The side columns never shrink
 * below their content: on a narrow page (History) the links were being
 * cut off, Profile first; there the search gives way instead.
 *
 * Picking a coin in search opens it in the terminal.
 */
export function AppHeader({ right }: { right?: React.ReactNode }) {
  const router = useRouter();
  return (
    <header className="relative z-30 flex shrink-0 flex-wrap items-center justify-between gap-2 rounded-2xl border border-line bg-panel px-3 py-2 lg:grid lg:grid-cols-[minmax(max-content,1fr)_minmax(0,28rem)_minmax(max-content,1fr)] lg:gap-3">
      <TopNav />
      <div className="order-last w-full lg:order-none lg:w-auto">
        <MarketSearch onSelect={(mint) => router.push(`/trade?mint=${mint}`)} />
      </div>
      <div className="flex items-center justify-end gap-2 lg:gap-3">
        {right}
        <HeaderMoney />
        <NotificationBell />
        <AccountMenu />
      </div>
    </header>
  );
}
