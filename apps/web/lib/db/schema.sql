-- cipher — the tables a rule has to survive in.
--
-- Run once against an empty database:
--   psql "$DATABASE_URL" -f apps/web/lib/db/schema.sql
--
-- Everything here exists because a rule must fire with the browser closed.
-- localStorage cannot do that: it lives in one tab on one machine, and the
-- machine is asleep at 3am when the stop should fire.

create table if not exists users (
  -- Privy's DID. Never generated here — the identity comes from the token.
  id          text primary key,
  created_at  timestamptz not null default now()
);

-- One paper account per user.
--
-- Numeric, not double precision. Binary floating point cannot represent 0.1,
-- and a ledger that is out by a cent per trade is a ledger nobody trusts by
-- the hundredth trade.
create table if not exists accounts (
  user_id       text primary key references users(id) on delete cascade,
  usdc          numeric(20, 8) not null,
  realised_usd  numeric(20, 8) not null,
  fees_usd      numeric(20, 8) not null,
  deposited_usd numeric(20, 8) not null,
  updated_at    timestamptz not null default now()
);

-- What is held, one row per market.
--
-- WAS TWO COLUMNS ON accounts: `sol` and `cost_basis`. One shelf, which is why
-- cipher could list every token on Solana and trade exactly one of them — the
-- ticket disabled itself on every market but SOL, because a buy would
-- otherwise have credited `sol` whatever the user clicked.
--
-- A row exists only while something is held. Going flat DELETES it rather than
-- writing a zero: otherwise the table accumulates a row for every coin ever
-- touched, and every read has to filter them out forever.
--
-- numeric(36, 18), wider than the cash columns, because a memecoin is not a
-- dollar. Nine decimals is normal on Solana and the quantities run to twelve
-- figures — 183,963,461 BONK for $500 — so the precision has to cover both
-- ends of the same column.
create table if not exists positions (
  user_id    text not null references users(id) on delete cascade,
  mint       text not null,
  qty        numeric(36, 18) not null,
  cost_basis numeric(36, 18) not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, mint)
);

create table if not exists fills (
  id           text primary key,
  user_id      text not null references users(id) on delete cascade,
  ts           bigint not null,
  -- WHICH COIN. The mint, never the symbol — anyone can mint a token called
  -- SOL. A fill without this was only readable because the ledger held one
  -- asset, and a trade history that cannot say what was traded is not one.
  mint         text not null,
  side         text not null check (side in ('buy', 'sell')),
  qty          numeric(36, 18) not null,
  price        numeric(36, 18) not null,
  fee_usd      numeric(20, 8) not null,
  realised_usd numeric(20, 8) not null,
  squawk       text,
  source       text not null
);
-- The devnet receipt for this fill: the signature of a Memo transaction that
-- carries the fill's own figures (lib/chain/receipts.ts). Null until written;
-- `pending:<ms>` while a function holds the claim to write it.
--
-- `alter ... add column if not exists` and not a column in the create above,
-- because this file is re-run against the live database and `create table if
-- not exists` does nothing to a table that already exists.
alter table fills add column if not exists receipt_sig text;
create index if not exists fills_unattested on fills (ts desc) where receipt_sig is null;
create index if not exists fills_by_user on fills (user_id, ts desc);
create index if not exists fills_by_market on fills (user_id, mint, ts desc);

-- The armed rules.
--
-- THRESHOLD AND DIRECTION ARE STORED, NOT DERIVED. In the browser the engine
-- keeps a sorted index in memory; a worker has no memory between ticks, so the
-- index has to be the database's. Writing the resolved threshold down at arm
-- time turns "which rules just crossed" into one indexed query instead of
-- loading every rule and resolving each one.
--
-- A trailing stop rewrites its own threshold as the high-water mark rises,
-- which is the only reason this column is ever updated after arming.
create table if not exists rules (
  id          text primary key,
  user_id     text not null references users(id) on delete cascade,
  market      text not null,
  side        text not null check (side in ('buy', 'sell')),
  -- The resting entry this exit waits for. Null when there isn't one.
  parent_id   text,
  trigger     jsonb not null,
  amount      jsonb not null,
  state       text not null check (
    state in ('unbound', 'armed', 'firing', 'filled', 'cancelled', 'expired', 'failed')
  ),
  armed_at    bigint not null,
  expires_at  bigint not null,
  entry_price numeric(20, 8),
  high_water  numeric(20, 8),
  attempts    int not null default 0,
  -- Resolved at bind time. Null for time-triggered rules, which the clock
  -- finds through expires_at and their own deadline instead.
  threshold   numeric(20, 8),
  direction   text check (direction in ('above', 'below')),
  deadline    bigint
);

-- The query the worker runs on every tick, made cheap.
--
-- Partial: only armed rules are ever searched, and they are a small fraction
-- of the table once the product has been running for a week. Without the
-- predicate the index carries every filled and cancelled rule forever.
create index if not exists rules_watching
  on rules (market, direction, threshold)
  where state = 'armed';

create index if not exists rules_deadlines
  on rules (deadline)
  where state = 'armed' and deadline is not null;

create index if not exists rules_by_user on rules (user_id, state);

-- The audit trail. APPEND ONLY — never updated, never deleted.
--
-- This is the evidence for "why did you sell my SOL". Every state change the
-- engine emits lands here with the price that caused it.
create table if not exists rule_transitions (
  id         bigserial primary key,
  rule_id    text not null,
  user_id    text not null,
  from_state text not null,
  to_state   text not null,
  at         bigint not null,
  reason     text not null,
  price      numeric(20, 8)
);
create index if not exists transitions_by_user on rule_transitions (user_id, at desc);

-- Proof the worker is alive.
--
-- A single row. The UI reads it and says "rules are not being watched right
-- now" when it goes stale, because silence is the one thing a user cannot act
-- on. A promise that a stop is being watched is worth exactly as much as the
-- evidence behind it.
create table if not exists heartbeat (
  id      int primary key default 1,
  beat_at timestamptz not null default now(),
  note    text,
  check (id = 1)
);
insert into heartbeat (id, beat_at) values (1, now()) on conflict (id) do nothing;

-- ── Social ──────────────────────────────────────────────────────────────────
--
-- A person as others see them. One row per user, created on first need with a
-- generated handle the user can change.
--
-- EVERYTHING IS PUBLIC BY DEFAULT, amounts included — the user's call, 28 Sep
-- 2026. `hide_amounts` is theirs to turn on: then others see what was traded,
-- the price and the percentage, never the size or the dollars.
--
-- Referrals live here rather than in their own table because each user has
-- exactly one code and at most one referrer, and the fee discount is read on
-- every trade — one row, one lookup. What a referrer has earned is not stored
-- at all: 30%, 3% and 2% of the fees paid by the three levels under them
-- (lib/social/referrals.ts), summed from the trades, so
-- there is no second ledger to drift from the first.
create table if not exists profiles (
  user_id       text primary key references users(id) on delete cascade,
  handle        text not null unique check (handle ~ '^[a-z0-9_]{3,20}$'),
  display_name  text check (char_length(display_name) <= 40),
  hide_amounts  boolean not null default false,
  referral_code text not null unique,
  referred_by   text references users(id) on delete set null,
  referred_at   timestamptz,
  created_at    timestamptz not null default now(),
  check (referred_by is null or referred_by <> user_id)
);
create index if not exists profiles_by_referrer on profiles (referred_by);

create table if not exists follows (
  follower_id text not null references users(id) on delete cascade,
  followee_id text not null references users(id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (follower_id, followee_id),
  check (follower_id <> followee_id)
);
create index if not exists follows_by_followee on follows (followee_id);

-- ── Attribution: whose sentence produced whose trade ────────────────────────
--
-- THE LEADERBOARD'S ONLY SOURCE, and the reason it can exist at all.
--
-- cipher ranks a trader on what they made OTHER people, never on their own
-- P&L. fomo ranks on public P&L and win rate; Axiom's Trader Scan ranks on a
-- wallet's own realised PnL. Both do it because that number is lying around
-- already. This one is not: influence is only observable at the instant a
-- stranger lifts your words into their own bar, and if nobody writes it down
-- then it is gone and the ranking is unbuildable forever after.
--
-- A row is written when someone presses "use this order". The sentence goes
-- into THEIR prompt bar and stops (lib/social/say.ts) — nothing executes
-- here, and most rows will never produce a fill. That is fine. The ones that
-- do are the entire differentiator.
create table if not exists says (
  id             bigserial primary key,
  author_id      text not null references users(id) on delete cascade,
  taker_id       text not null references users(id) on delete cascade,
  at             bigint not null,
  mint           text not null,
  -- The sentence as it was handed over, so the leaderboard can show what was
  -- actually said rather than a reconstruction of it.
  sentence       text not null,
  -- The author's own fill that carried the sentence into the feed.
  source_fill_id text references fills(id) on delete set null,
  -- Lifting your own sentence is not influence.
  check (author_id <> taker_id)
);
create index if not exists says_by_author on says (author_id, at desc);
create index if not exists says_by_taker on says (taker_id, at desc);

-- WHOSE SENTENCE THIS POSITION CAME FROM.
--
-- It lives on the POSITION, not on the fill, because what gets attributed is
-- an episode rather than a trade. You take someone's order, you buy, you add
-- twice, you sell in three pieces — the profit lands on the last sell and has
-- to find its way back to the sentence that started the whole thing.
--
-- The position row exists for exactly as long as the episode does, and
-- saveFill DELETES it when the position goes flat. So attribution ends by
-- itself, and buying the same coin again next week on your own judgement is
-- yours. Re-entries fall out for free, the same way they do everywhere else
-- in this engine.
alter table positions add column if not exists say_id bigint references says(id) on delete set null;

-- The episode this fill belonged to, copied down from the position as it is
-- written — because the position row is gone by the time anyone counts, and
-- the realised number on a closing sell is the whole point.
alter table fills add column if not exists say_id bigint references says(id) on delete set null;
create index if not exists fills_attributed on fills (say_id) where say_id is not null;

-- ── Markets and prices ──────────────────────────────────────────────────────
--
-- The mint is the identity, not the symbol. Anyone can mint a token called BONK
-- with the same logo for a couple of dollars; only the mint address is unique,
-- and it is what the engine keys a rule on.

create table if not exists markets (
  mint      text primary key,
  symbol    text not null,
  name      text not null,
  decimals  int  not null,
  verified  boolean not null default false,
  added_at  timestamptz not null default now()
);

-- The latest price per market. One row each, upserted.
--
-- block_id is the Solana slot the price was derived at, and it is not
-- decoration: a price that is merely FLAT looks exactly like a feed that has
-- died, and the slot is what separates them. It also orders concurrent writes —
-- two workers can write the same mint in the same second with prices from
-- different slots, and the older one must not win.
create table if not exists market_prices (
  mint          text primary key,
  usd           numeric(30, 12) not null,
  block_id      bigint not null,
  liquidity_usd numeric(20, 2),
  change_24h    numeric(12, 4),
  at            bigint not null
);

-- Append-only price history, sampled into ten-second buckets.
--
-- Two jobs. It is the audit trail for the FEED — a fire at $71 is defensible
-- if the feed was moving and indefensible if it had been stuck for ten minutes,
-- and only this can tell them apart. And it is the raw material for candles on
-- tokens no data vendor covers, which is every interesting one. The bucket is
-- part of the key so repeated writes inside one bucket collapse to a single
-- row rather than a row per user per second for a number identical across all
-- of them.
create table if not exists price_ticks (
  mint     text not null,
  bucket   bigint not null,
  usd      numeric(30, 12) not null,
  block_id bigint not null,
  primary key (mint, bucket)
);
create index if not exists ticks_by_mint on price_ticks (mint, bucket desc);

-- ── The prompt log ──────────────────────────────────────────────────────────
--
-- Every sentence typed or spoken at Sana, what it compiled to, and what
-- happened next. Three jobs, and only the first is obvious:
--
--   1. IT IS HOW THE PARSER IMPROVES. The grammar covers what we imagined
--      people would type; this records what they actually type. The sentences
--      that end in `refused` are next month's grammar rules, and the ones the
--      model answered are the ones a rule would make free and instant.
--   2. It is the traction number. "74% of sentences produced a valid order,
--      31% carried an exit" is a fact about the product; signups are not.
--   3. It is the audit trail's missing half. rule_transitions says what the
--      engine did; this says what the person asked for, in their words, which
--      is the evidence for "I never said sell".
--
-- `user_id` is null for a signed-out visitor: the sentence is still worth
-- having and there is nobody to attach it to. No other identifier is stored.
create table if not exists prompts (
  id        bigserial primary key,
  user_id   text,
  at        bigint not null,
  -- The sentence as typed. Capped on the way in, not here, so a long one is
  -- refused by the route rather than silently truncated by Postgres.
  text      text   not null,
  -- grammar | model | none — which reader produced the answer. The ratio is
  -- the cost control: every sentence the grammar wins back is a request we
  -- stop paying for.
  reader    text   not null,
  provider  text,
  -- The Intent kind: order | clarify | refusal | query | screen | rules | ui
  kind      text   not null,
  reason    text,
  -- The compiled OrderSpec, when there was one. jsonb so the exits can be
  -- counted without parsing text: "how many orders carried a stop" is the
  -- question this product lives or dies on.
  spec      jsonb,
  -- executed | asked | refused | failed — what the person ended up with.
  outcome   text   not null,
  market    text,
  ms        int
);
-- Newest first, and id breaks the tie: two sentences can share a millisecond,
-- and an audit trail that reorders itself is worth nothing (see the
-- rule_transitions note in CLAUDE.md).
create index if not exists prompts_by_time on prompts (at desc, id desc);
create index if not exists prompts_by_user on prompts (user_id, at desc);

-- Real swaps. One row per transaction a person signed, whether or not it
-- landed. Separate from `fills` on purpose: that table is the paper ledger,
-- and a real trade must never be able to change a paper balance or be
-- mistaken for one in the feed.
--
-- Append-only. The chain is the record of what moved; this is the record of
-- what was ASKED — the sentence beside the signature — which the chain does
-- not have and "why did you sell my SOL" needs.
create table if not exists live_fills (
  id          bigserial primary key,
  user_id     text   not null,
  at          bigint not null,
  wallet      text   not null,
  mint        text   not null,
  side        text   not null,
  -- Base units actually moved, as reported by the execution. Text because a
  -- uint64 does not fit a signed bigint.
  in_amount   text,
  out_amount  text,
  usd         double precision,
  -- The transaction signature. Null when it never landed.
  signature   text,
  ok          boolean not null,
  error       text,
  -- The sentence that placed it.
  said        text
);
create index if not exists live_fills_by_user on live_fills (user_id, at desc, id desc);

-- Real resting orders (stops, targets, limits) placed on Jupiter's trigger
-- service. The trail for "why did my coins sell": the sentence beside the
-- exact order that was sent and what Jupiter answered. Append-only.
create table if not exists live_orders (
  id          bigserial primary key,
  user_id     text   not null,
  at          bigint not null,
  wallet      text   not null,
  mint        text   not null,
  -- single | oco | otoco
  kind        text   not null,
  -- The order body sent to Jupiter, as JSON text.
  spec        text   not null,
  -- The receipt line shown to the person.
  says        text,
  jupiter_id  text,
  -- The deposit transaction's signature.
  signature   text,
  -- placed | unknown | refused
  outcome     text   not null,
  error       text,
  said        text
);
create index if not exists live_orders_by_user on live_orders (user_id, at desc, id desc);

-- Everything a person expects from fomo or Axiom that cipher did not yet
-- store, plus the two things cipher adds on top: transparency and the prompt.
--
-- ADDITIVE ONLY. Every statement is `if not exists`; nothing existing is
-- altered or dropped, so running this twice, or on a database that already
-- has some of it, changes nothing that is there.
--
-- user_id is Privy's DID as text, like live_fills and prompts, and carries no
-- foreign key for the same reason: a real-money row must never fail to write
-- because some other table has not caught up. Market data (every token,
-- every chain trade, candles, holders) is NOT stored: it is rented from
-- Jupiter, Helius and the relay, which is how cipher shows what fomo and
-- Axiom show without their data centres.

-- ═══════════════════════════ PARITY: what fomo and Axiom have ════════════

-- Starred coins, in the order the person arranged them.
create table if not exists watchlist (
  user_id   text   not null,
  mint      text   not null,
  position  int    not null default 0,
  added_at  bigint not null,
  primary key (user_id, mint)
);

-- Coins the person chose not to see: airdropped spam in a real wallet.
create table if not exists hidden_tokens (
  user_id   text   not null,
  mint      text   not null,
  hidden_at bigint not null,
  primary key (user_id, mint)
);

-- "Tell me when BONK crosses $0.00003." Telling, never trading: an alert
-- that trades is a rule, and rules live in `rules` / `live_orders`.
create table if not exists price_alerts (
  id          bigserial primary key,
  user_id     text   not null,
  mint        text   not null,
  -- above | below | change_pct (value is a percent, from ref_price)
  condition   text   not null check (condition in ('above', 'below', 'change_pct')),
  value       double precision not null,
  ref_price   double precision,
  created_at  bigint not null,
  fired_at    bigint,
  -- once: off after it fires; every: re-arms when the price goes back
  repeat      text   not null default 'once' check (repeat in ('once', 'every')),
  active      boolean not null default true,
  note        text check (char_length(note) <= 140)
);
create index if not exists price_alerts_active on price_alerts (mint) where active;
create index if not exists price_alerts_by_user on price_alerts (user_id, created_at desc);

-- The knobs that should not reset when the browser is cleared.
create table if not exists user_settings (
  user_id             text primary key,
  slippage_bps        int     not null default 300 check (slippage_bps between 1 and 5000),
  priority            text    not null default 'normal' check (priority in ('normal', 'high', 'turbo')),
  private_submission  boolean not null default true,
  tip_sol             double precision,
  -- the four amount buttons, in dollars for a buy and percent for a sell
  buy_presets         jsonb   not null default '[10, 100, 500, 1000]',
  sell_presets        jsonb   not null default '[25, 50, 75, 100]',
  quick_buy_usd       double precision,
  chart_interval      text    not null default '1h',
  chart_mode          text    not null default 'price' check (chart_mode in ('price', 'mcap')),
  timezone            text,
  hide_amounts        boolean not null default false,
  -- which events send a notification, by kind (see notifications.kind)
  notify              jsonb   not null default '{"fill": true, "stop": true, "target": true, "limit": true, "alert": true, "copy": true, "follow": false}',
  updated_at          bigint  not null
);

-- What happened while the tab was closed: a stop fired, a limit filled, an
-- alert crossed, a leader traded. Read state per row.
create table if not exists notifications (
  id        bigserial primary key,
  user_id   text   not null,
  at        bigint not null,
  kind      text   not null,
  title     text   not null check (char_length(title) <= 120),
  body      text   check (char_length(body) <= 600),
  -- what it is about, so a tap opens it: ('live_order', '42'), ('alert', '7')
  ref_kind  text,
  ref_id    text,
  read_at   bigint
);
create index if not exists notifications_by_user on notifications (user_id, at desc, id desc);
create index if not exists notifications_unread on notifications (user_id) where read_at is null;

-- Where a notification can go besides the page. Telegram first: fomo,
-- Axiom and the bots all live there, and CLAUDE.md ships Telegram + PWA.
create table if not exists notification_channels (
  user_id    text not null,
  -- telegram | push (a PWA push subscription) | email
  channel    text not null check (channel in ('telegram', 'push', 'email')),
  address    text not null,
  linked_at  bigint not null,
  active     boolean not null default true,
  primary key (user_id, channel, address)
);

-- REAL-MONEY POSITIONS, with a cost basis. live_fills is the raw trail;
-- this is what P&L per coin is read from. Base units as text (uint64).
create table if not exists live_positions (
  user_id      text   not null,
  wallet       text   not null,
  mint         text   not null,
  qty          text   not null default '0',
  decimals     int    not null default 0,
  -- average-cost basis, in dollars, of what is held now
  cost_usd     double precision not null default 0,
  realised_usd double precision not null default 0,
  fees_usd     double precision not null default 0,
  opened_at    bigint not null,
  updated_at   bigint not null,
  primary key (user_id, mint)
);

-- Money in and out of the wallet that is not a trade. Tokens that arrive by
-- transfer have NO cost basis (CLAUDE.md), and this is where that is known.
create table if not exists wallet_transfers (
  id           bigserial primary key,
  user_id      text   not null,
  wallet       text   not null,
  direction    text   not null check (direction in ('in', 'out')),
  mint         text   not null,
  amount       text   not null,
  usd          double precision,
  counterparty text,
  signature    text   not null unique,
  at           bigint not null
);
create index if not exists wallet_transfers_by_user on wallet_transfers (user_id, at desc);

-- The portfolio chart: equity over time, one row per user per mode per hour.
create table if not exists portfolio_snapshots (
  user_id        text   not null,
  mode           text   not null check (mode in ('paper', 'live')),
  at             bigint not null,
  equity_usd     double precision not null,
  cash_usd       double precision not null,
  holdings_usd   double precision not null,
  realised_usd   double precision not null default 0,
  unrealised_usd double precision not null default 0,
  primary key (user_id, mode, at)
);

-- Axiom's wallet tracker: other wallets a person watches.
create table if not exists tracked_wallets (
  user_id   text not null,
  address   text not null,
  label     text check (char_length(label) <= 40),
  notify    boolean not null default false,
  added_at  bigint not null,
  primary key (user_id, address)
);
create index if not exists tracked_wallets_by_address on tracked_wallets (address);

-- Referrals. profiles.referred_by says WHO; these say what each referral
-- EARNED and what was paid out. NOT WRITTEN YET, and three levels (19 Dec 2026)
-- need unique (source_kind, source_id, referrer_id) below before it is: one
-- trade now owes up to three people. Was: a referrer is owed 20% of the fees their
-- invitees generate (2 Dec 2026), and paying that needs a ledger.
create table if not exists referral_earnings (
  id           bigserial primary key,
  referrer_id  text   not null,
  referee_id   text   not null,
  -- the fee it came from: ('live_fill', id) or ('fill', id)
  source_kind  text   not null,
  source_id    text   not null,
  fee_usd      double precision not null,
  share_usd    double precision not null,
  at           bigint not null,
  payout_id    bigint,
  unique (source_kind, source_id)
);
create index if not exists referral_earnings_unpaid on referral_earnings (referrer_id) where payout_id is null;

create table if not exists referral_payouts (
  id         bigserial primary key,
  user_id    text   not null,
  usd        double precision not null,
  sol        double precision,
  wallet     text   not null,
  -- pending | sent | failed
  status     text   not null default 'pending' check (status in ('pending', 'sent', 'failed')),
  signature  text unique,
  at         bigint not null
);

-- Axiom's points: what a person earned and why. Append-only.
create table if not exists points_ledger (
  id       bigserial primary key,
  user_id  text   not null,
  at       bigint not null,
  points   bigint not null,
  reason   text   not null,
  ref_kind text,
  ref_id   text
);
create index if not exists points_by_user on points_ledger (user_id, at desc);

-- ═════════════════════ COPY TRADING (phase 4, tables now) ════════════════
-- CLAUDE.md: one swap pro-rata, never N; the leader is ranked and paid on
-- what copiers MADE, 10% of copier profit above a per-pair high-water mark.

create table if not exists copy_subscriptions (
  id            bigserial primary key,
  copier_id     text   not null,
  leader_id     text   not null,
  mode          text   not null check (mode in ('paper', 'live')),
  -- how a leader's trade is sized for this copier
  size_kind     text   not null check (size_kind in ('fixed_usd', 'proportional')),
  size_value    double precision not null,
  max_trade_usd double precision,
  max_total_usd double precision,
  copy_sells    boolean not null default true,
  active        boolean not null default true,
  created_at    bigint not null,
  ended_at      bigint,
  check (copier_id <> leader_id)
);
create unique index if not exists copy_one_active on copy_subscriptions (copier_id, leader_id, mode) where active;
create index if not exists copy_by_leader on copy_subscriptions (leader_id) where active;

-- One row per leader trade per copier: what was copied, or why not.
create table if not exists copy_trades (
  id              bigserial primary key,
  subscription_id bigint not null references copy_subscriptions(id),
  leader_ref      text   not null,
  copier_ref      text,
  -- the one pooled swap this copy was part of
  batch_id        text,
  at              bigint not null,
  status          text   not null check (status in ('copied', 'skipped', 'failed')),
  reason          text,
  usd             double precision,
  unique (subscription_id, leader_ref)
);

-- The per-pair high-water mark: profit share is owed only on NEW highs, so a
-- leader can never be paid while the copier is down.
create table if not exists copy_hwm (
  subscription_id   bigint primary key references copy_subscriptions(id),
  high_water_usd    double precision not null default 0,
  copier_profit_usd double precision not null default 0,
  shared_usd        double precision not null default 0,
  updated_at        bigint not null
);

create table if not exists leader_payouts (
  id               bigserial primary key,
  leader_id        text   not null,
  subscription_id  bigint references copy_subscriptions(id),
  usd              double precision not null,
  status           text   not null default 'pending' check (status in ('pending', 'sent', 'failed')),
  signature        text unique,
  at               bigint not null
);

-- ═══════════════ TRANSPARENCY: what cipher adds on top ══════════════════

-- EVERY REAL TRADE, PRICED IN THE OPEN. What was quoted, what arrived, and
-- every cost by name: cipher's fee, Jupiter's, the network's, the pool's.
-- fomo's complaint ("$500 ... ending up with only $468") is answered here
-- with the receipt, per trade, for anyone who asks.
create table if not exists execution_reports (
  live_fill_id       bigint primary key,
  user_id            text   not null,
  at                 bigint not null,
  mint               text   not null,
  side               text   not null,
  usd                double precision,
  quoted_out         text,
  actual_out         text,
  quoted_price_usd   double precision,
  fill_price_usd     double precision,
  -- positive = worse than quoted
  slippage_bps       double precision,
  price_impact_bps   double precision,
  cipher_fee_usd     double precision,
  jupiter_fee_usd    double precision,
  network_fee_sol    double precision,
  priority_fee_sol   double precision,
  route              text,
  -- from the click to the landed transaction
  latency_ms         int
);
create index if not exists execution_reports_by_user on execution_reports (user_id, at desc);

-- What happened to each real resting order after it was placed, from
-- Jupiter's own history: filled, cancelled, expired, failed, with the chain
-- signature. live_orders says what was asked; this says what was done.
create table if not exists live_order_events (
  id          bigserial primary key,
  jupiter_id  text   not null,
  user_id     text   not null,
  at          bigint not null,
  event       text   not null,
  signature   text,
  in_amount   text,
  out_amount  text,
  price_usd   double precision,
  detail      text,
  unique (jupiter_id, event, signature)
);
create index if not exists live_order_events_by_order on live_order_events (jupiter_id, at);

-- Leaders ranked on what they made OTHER people, by day. Public by design:
-- the leaderboard is a claim about other people's returns, so its inputs
-- are kept, not just its output.
create table if not exists leader_stats (
  leader_id          text   not null,
  day                date   not null,
  copiers            int    not null default 0,
  copied_usd         double precision not null default 0,
  copier_profit_usd  double precision not null default 0,
  own_profit_usd     double precision not null default 0,
  primary key (leader_id, day)
);

-- What cipher itself earned, per day and source: the fee side of the
-- transparency page. Totals only; per-trade detail is execution_reports.
create table if not exists fee_ledger (
  day         date   not null,
  source      text   not null,
  trades      int    not null default 0,
  volume_usd  double precision not null default 0,
  fees_usd    double precision not null default 0,
  primary key (day, source)
);

-- ═══════════════════════ THE PROMPT: what cipher adds ══════════════════

-- The person's verdict on how a sentence was read: right, wrong, or "I
-- meant this". prompts says what the compiler did; this says whether that
-- was what was meant, which is the only way the grammar learns what the
-- corpus missed (sixty real sentences found more than the corpus did).
create table if not exists prompt_feedback (
  id         bigserial primary key,
  prompt_id  bigint not null references prompts(id),
  user_id    text,
  at         bigint not null,
  verdict    text   not null check (verdict in ('right', 'wrong', 'partly')),
  meant      text   check (char_length(meant) <= 400),
  unique (prompt_id, user_id)
);

-- Sentences a person keeps: "buy $50 and stop at -20%" as a one-tap button.
create table if not exists saved_prompts (
  id         bigserial primary key,
  user_id    text   not null,
  label      text   check (char_length(label) <= 40),
  sentence   text   not null check (char_length(sentence) <= 400),
  position   int    not null default 0,
  created_at bigint not null,
  uses       int    not null default 0
);
create index if not exists saved_prompts_by_user on saved_prompts (user_id, position);

-- The Jupiter session that lets the SERVER watch a person's real resting
-- orders, so a limit or stop that fills while every tab is closed is booked
-- and notified within a minute. Both tokens are encrypted (lib/crypto/seal.ts)
-- with a key that is not in this database. Jupiter's tokens cannot move
-- coins (every deposit and withdrawal needs the wallet's signature) but can
-- cancel or edit an order, which is why they are sealed at all.
create table if not exists jupiter_sessions (
  user_id          text primary key,
  wallet           text   not null,
  refresh_sealed   text   not null,
  access_sealed    text,
  access_expires   bigint not null default 0,
  -- A claim, so only one caller rotates the refresh token at a time:
  -- Jupiter revokes the whole session if a used refresh token is replayed.
  refreshing_until bigint not null default 0,
  active           boolean not null default true,
  last_sync        bigint not null default 0,
  last_error       text,
  updated_at       bigint not null
);
create index if not exists jupiter_sessions_due on jupiter_sessions (active, last_sync);

-- Report a bug (migrations/008-bug-reports.sql).
create table if not exists bug_reports (
  id          bigserial primary key,
  user_id     text,
  message     text   not null check (char_length(message) between 1 and 4000),
  page        text,
  browser     text,
  at          bigint not null
);
create index if not exists bug_reports_by_time on bug_reports (at desc);

-- Posts (migrations/009-posts.sql).
create table if not exists posts (
  id          bigserial primary key,
  author_id   text    not null references users(id) on delete cascade,
  at          bigint  not null,
  body        text    not null check (char_length(body) between 1 and 3000),
  -- The coin the post is about, if any, and where it stood when written:
  -- read by the server from Jupiter, never taken from the browser.
  mint        text,
  symbol      text,
  price_usd   double precision,
  cap_usd     double precision,
  pinned      boolean not null default false,
  deleted     boolean not null default false
);
create index if not exists posts_by_author on posts (author_id, at desc);
create index if not exists posts_by_mint on posts (mint, at desc) where mint is not null;
create index if not exists posts_by_time on posts (at desc);

-- Post likes, reposts, comments, views (migrations/010-post-engagement.sql).
create table if not exists post_likes (
  post_id  bigint not null references posts(id) on delete cascade,
  user_id  text   not null references users(id) on delete cascade,
  at       bigint not null,
  primary key (post_id, user_id)
);
create index if not exists post_likes_by_user on post_likes (user_id);

create table if not exists post_reposts (
  post_id  bigint not null references posts(id) on delete cascade,
  user_id  text   not null references users(id) on delete cascade,
  at       bigint not null,
  primary key (post_id, user_id)
);
create index if not exists post_reposts_by_time on post_reposts (at desc);

create table if not exists post_comments (
  id         bigserial primary key,
  post_id    bigint not null references posts(id) on delete cascade,
  author_id  text   not null references users(id) on delete cascade,
  at         bigint not null,
  body       text   not null check (char_length(body) between 1 and 1000),
  deleted    boolean not null default false
);
create index if not exists post_comments_by_post on post_comments (post_id, at);

-- One row per post per viewing session (a signed-in user, or a random id a
-- signed-out browser keeps), so a view count is people, not page loads.
create table if not exists post_views (
  post_id  bigint not null references posts(id) on delete cascade,
  viewer   text   not null,
  at       bigint not null,
  primary key (post_id, viewer)
);
