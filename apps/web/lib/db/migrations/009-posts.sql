-- Posts (31 Dec 2026, the user): what a trader writes, on their profile and
-- on a coin's page; Cipher's thesis. Run once in Supabase's SQL editor; until
-- it runs, the Post box says posting is not set up yet.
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
