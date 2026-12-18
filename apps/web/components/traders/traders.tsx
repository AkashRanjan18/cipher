"use client";

import { AppHeader } from "@/components/nav/app-header";
import { FeedList, LeaderList } from "@/components/trade/rail";

/**
 * The same leaderboard and feed the terminal's left panel shows, side by
 * side, not copies of them. Ranked on what a trader made OTHER people
 * (CLAUDE.md), and nothing here is invented: empty boards say so.
 */
export function Traders() {
  return (
    <div className="mx-auto flex h-dvh w-full max-w-[1320px] flex-col gap-3 p-2 sm:px-4 sm:pt-3">
      <AppHeader />
      <div className="px-1 pt-2">
        <h1 className="font-sans text-[22px] font-bold tracking-tight text-champagne">Traders</h1>
        <p className="mt-0.5 font-sans text-[12.5px] text-ash">Ranked on what they made the people who copied them, not on their own profit.</p>
      </div>
      <main className="grid min-h-0 flex-1 gap-3 overflow-y-auto pb-2 lg:grid-cols-2 lg:overflow-hidden">
        <Panel title="Leaderboard">
          <LeaderList />
        </Panel>
        <Panel title="Feed">
          <FeedList />
        </Panel>
      </main>
    </div>
  );
}

function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="flex min-h-0 flex-col overflow-hidden rounded-2xl border border-line bg-ink">
      <h2 className="shrink-0 border-b border-hairline px-3 py-2.5 font-sans text-[13px] font-semibold text-champagne">{title}</h2>
      <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
    </section>
  );
}
