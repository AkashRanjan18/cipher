"use client";

import { useState } from "react";
import { usePrivy } from "@privy-io/react-auth";
import { PostBox, PostList, usePosts } from "@/components/social/posts";
import { useLiveToken } from "@/lib/auth/use-live-token";
import { fetchMe } from "@/lib/social/client";
import { useEffect } from "react";

/**
 * POSTS ON A COIN, on its trading page: fomo's thesis card, by Cipher's name.
 * Write why you are in the coin; it is stamped with the market cap at that
 * moment, and every post shows how far the price has moved since.
 */
export function CoinPosts({ mint, symbol, price }: { mint: string; symbol: string; price: number | null }) {
  const [bump, setBump] = useState(0);
  const posts = usePosts({ mint }, bump);
  const me = useMyHandle();
  return (
    <section className="flex shrink-0 flex-col gap-2 rounded-2xl border border-line bg-panel p-3">
      <h2 className="font-sans text-[16px] font-bold text-champagne">Posts on {symbol}</h2>
      <PostBox key={mint} mint={mint} symbol={symbol} onPosted={() => setBump((n) => n + 1)} />
      <div className="max-h-[420px] overflow-y-auto">
        <PostList posts={posts} priceNow={price} mine={me} showCoin={false} onChanged={() => setBump((n) => n + 1)} empty={`Nobody has posted about ${symbol} yet.`} />
      </div>
    </section>
  );
}

function useMyHandle(): string | null {
  const { authenticated } = usePrivy();
  const liveToken = useLiveToken();
  const [h, setH] = useState<string | null>(null);
  useEffect(() => {
    if (!authenticated) return setH(null);
    void liveToken().then(fetchMe).then((m) => setH(m?.profile.handle ?? null));
  }, [authenticated, liveToken]);
  return h;
}
