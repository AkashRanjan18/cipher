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
