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
-- EARNED and what was paid out. A referrer is owed 20% of the fees their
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
