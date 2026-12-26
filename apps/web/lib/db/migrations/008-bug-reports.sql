-- Report a bug, from the account menu (27 Dec 2026).
-- Vercel Hobby keeps logs for an hour, so a report written only to the log
-- would be gone before anyone read it. Run this once in Supabase's SQL editor;
-- until it runs, the form says "not set up yet" instead of pretending to send.
create table if not exists bug_reports (
  id          bigserial primary key,
  user_id     text,
  message     text   not null check (char_length(message) between 1 and 4000),
  page        text,
  browser     text,
  at          bigint not null
);
create index if not exists bug_reports_by_time on bug_reports (at desc);
