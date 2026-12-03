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
-- at all: it is 25% of the fees their invitees paid, summed from `fills`, so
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
