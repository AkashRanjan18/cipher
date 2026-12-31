-- Likes, reposts, comments and views on posts (31 Dec 2026, the user).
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
