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
