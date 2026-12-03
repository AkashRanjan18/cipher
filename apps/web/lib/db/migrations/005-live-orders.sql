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
