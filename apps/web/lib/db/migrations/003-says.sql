-- 003 — attribution, so the leaderboard has a number to rank on.
--
-- Run against Neon before the leaderboard means anything in production.
-- schema.sql carries the same statements for a fresh database; this file is
-- for the one that already exists.

create table if not exists says (
  id             bigserial primary key,
  author_id      text not null references users(id) on delete cascade,
  taker_id       text not null references users(id) on delete cascade,
  at             bigint not null,
  mint           text not null,
  sentence       text not null,
  source_fill_id text references fills(id) on delete set null,
  check (author_id <> taker_id)
);
create index if not exists says_by_author on says (author_id, at desc);
create index if not exists says_by_taker on says (taker_id, at desc);

alter table positions add column if not exists say_id bigint references says(id) on delete set null;
alter table fills     add column if not exists say_id bigint references says(id) on delete set null;
create index if not exists fills_attributed on fills (say_id) where say_id is not null;
