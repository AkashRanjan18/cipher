/*
 * The parity and transparency tables (migration 006): they exist, run twice
 * without harm (the harness applies the schema twice), and refuse the rows
 * that would be bugs.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { database } from "./harness.ts";

const TABLES = [
  "watchlist", "hidden_tokens", "price_alerts", "user_settings", "notifications", "notification_channels",
  "live_positions", "wallet_transfers", "portfolio_snapshots", "tracked_wallets", "referral_earnings",
  "referral_payouts", "points_ledger", "copy_subscriptions", "copy_trades", "copy_hwm", "leader_payouts",
  "execution_reports", "live_order_events", "leader_stats", "fee_ledger", "prompt_feedback", "saved_prompts",
  "live_orders",
];

test("every table is there", async () => {
  const { pg } = await database();
  const r = await pg.query<{ table_name: string }>(
    "select table_name from information_schema.tables where table_schema = 'public'",
  );
  const have = new Set(r.rows.map((x) => x.table_name));
  for (const t of TABLES) assert.ok(have.has(t), `missing ${t}`);
});

test("settings fill in their defaults from one row", async () => {
  const { pg } = await database();
  await pg.query("insert into user_settings (user_id, updated_at) values ('did:a', 1)");
  const r = await pg.query<{ slippage_bps: number; buy_presets: number[] }>("select * from user_settings where user_id = 'did:a'");
  assert.equal(r.rows[0].slippage_bps, 300);
  assert.deepEqual(r.rows[0].buy_presets, [10, 100, 500, 1000]);
});

test("nobody can copy themselves, and one live copy of a leader at a time", async () => {
  const { pg } = await database();
  await assert.rejects(pg.query(
    "insert into copy_subscriptions (copier_id, leader_id, mode, size_kind, size_value, created_at) values ('a', 'a', 'live', 'fixed_usd', 10, 1)",
  ));
  const add = "insert into copy_subscriptions (copier_id, leader_id, mode, size_kind, size_value, created_at) values ('a', 'b', 'live', 'fixed_usd', 10, 1)";
  await pg.query(add);
  await assert.rejects(pg.query(add));
});

test("a fee is credited to a referrer once, however often the job runs", async () => {
  const { pg } = await database();
  const add = "insert into referral_earnings (referrer_id, referee_id, source_kind, source_id, fee_usd, share_usd, at) values ('a', 'b', 'live_fill', '7', 1, 0.2, 1)";
  await pg.query(add);
  await assert.rejects(pg.query(add));
});

test("an alert must say which way", async () => {
  const { pg } = await database();
  await assert.rejects(pg.query("insert into price_alerts (user_id, mint, condition, value, created_at) values ('a', 'm', 'sideways', 1, 1)"));
});
