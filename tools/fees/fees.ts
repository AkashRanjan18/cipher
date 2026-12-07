/**
 * cipher's fee collection on Solana: set it up once, check it, claim from it.
 *
 *   npm run fees -- status            read-only: what exists, what it holds
 *   npm run fees -- setup             dry run: builds and SIMULATES, sends nothing
 *   npm run fees -- setup --send      creates the accounts (spends ~0.0065 SOL)
 *   npm run fees -- claim             dry run of moving collected fees out
 *   npm run fees -- claim --send      claims them into the fee wallet's own accounts
 *
 * WHY A SEPARATE FOLDER. Jupiter's referral SDK brings @solana/web3.js v1 and
 * Anchor. The app runs on @solana/kit through Privy, and two Solana SDKs in one
 * bundle is the version tangle CLAUDE.md warns about. This runs by hand on one
 * machine, never on Vercel, so it gets its own package.json.
 *
 * WHAT IT CREATES. Swaps on cipher already name a referral account and a fee
 * rate (lib/live/gate.ts, lib/live/jupiter.ts); Jupiter takes the fee only
 * when that account exists AND has a token account for the swap's fee mint.
 * Fee mint priority is SOL, then stablecoins — so a memecoin bought with SOL
 * pays its fee in SOL, and SOL plus USDC covers nearly every trade:
 *
 *   referral account   cipher's id in Jupiter's referral program, under the
 *                      Jupiter Ultra project; the fee wallet is its owner
 *   SOL fee account    where fees paid in SOL land
 *   USDC fee account   where fees paid in USDC land
 *
 * Jupiter keeps 20% of every fee. Each account is a one-time rent deposit,
 * returned if it is ever closed.
 *
 * The key is read from C:\Users\TODI\cipher-fee-wallet.json and never printed.
 */
import { readFileSync } from "node:fs";
import { Connection, Keypair, PublicKey, VersionedTransaction, type Transaction } from "@solana/web3.js";
import { ReferralProvider } from "@jup-ag/referral-sdk";

const KEY_FILE = process.env.FEE_WALLET_FILE ?? "C:/Users/TODI/cipher-fee-wallet.json";
const RPC = process.env.SOLANA_RPC ?? "https://api.mainnet-beta.solana.com";
const EXPECTED_WALLET = "FZRtod7xnmcgC7nJYXeTYR3pkmhhs2AViyHL2vJA7VQb";
/* Jupiter Ultra's project in the referral program (developers.jup.ag, Add Integrator Fees). */
const JUPITER_PROJECT = new PublicKey("DkiqsTrw1u1bYFumumC7sCG2S8K25qc2vemJFHyW2wJc");
/* The referral account's name. Its address is derived from it: same name, same address. */
const NAME = "cipher";
const MINTS: Record<string, PublicKey> = {
  SOL: new PublicKey("So11111111111111111111111111111111111111112"),
  USDC: new PublicKey("EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v"),
};
const LAMPORTS = 1e9;
const sol = (lamports: number) => `${(lamports / LAMPORTS).toFixed(6)} SOL`;

function wallet(): Keypair {
  const file = JSON.parse(readFileSync(KEY_FILE, "utf8")) as { secretKeyBytes?: number[] };
  if (!Array.isArray(file.secretKeyBytes) || file.secretKeyBytes.length !== 64) throw new Error(`${KEY_FILE}: no 64-byte secretKeyBytes`);
  const kp = Keypair.fromSecretKey(Uint8Array.from(file.secretKeyBytes));
  /* A wrong file would create accounts owned by someone else's wallet. */
  if (kp.publicKey.toBase58() !== EXPECTED_WALLET) throw new Error(`key file is for ${kp.publicKey.toBase58()}, expected ${EXPECTED_WALLET}`);
  return kp;
}

const conn = new Connection(RPC, "confirmed");
const provider = new ReferralProvider(conn);
const referralPubKey = provider.getReferralAccountWithNamePubKey({ projectPubKey: JUPITER_PROJECT, name: NAME });

async function exists(pk: PublicKey): Promise<boolean> {
  return (await conn.getAccountInfo(pk)) !== null;
}

/* The fee account for a mint, at the address the V2 instructions use. */
async function feeAccount(mint: PublicKey): Promise<PublicKey> {
  const info = await conn.getAccountInfo(mint);
  if (!info) throw new Error(`mint ${mint.toBase58()} not found`);
  return provider.getReferralTokenAccountPubKeyV2({ referralAccountPubKey: referralPubKey, mint, tokenProgramId: info.owner });
}

async function status(): Promise<{ referral: boolean; fees: Record<string, boolean>; balance: number }> {
  const me = wallet().publicKey;
  const balance = await conn.getBalance(me);
  console.log(`fee wallet        ${me.toBase58()}   ${sol(balance)}`);
  const referral = await exists(referralPubKey);
  console.log(`referral account  ${referralPubKey.toBase58()}   ${referral ? "EXISTS" : "not created"}`);
  const fees: Record<string, boolean> = {};
  for (const [label, mint] of Object.entries(MINTS)) {
    const acct = await feeAccount(mint);
    fees[label] = await exists(acct);
    let held = "";
    if (fees[label]) {
      const b = await conn.getTokenAccountBalance(acct).catch(() => null);
      held = b ? `   holds ${b.value.uiAmountString} ${label} unclaimed` : "";
    }
    console.log(`${label.padEnd(4)} fee account  ${acct.toBase58()}   ${fees[label] ? "EXISTS" : "not created"}${held}`);
  }
  const ready = referral && Object.values(fees).every(Boolean);
  console.log(ready
    ? `\nREADY. On Vercel (Production): JUP_REFERRAL_ACCOUNT=${referralPubKey.toBase58()}`
    : "\nNOT READY: run `npm run fees -- setup` to see what would be created.");
  return { referral, fees, balance };
}

/**
 * Simulate first, always: the payer's balance after the simulation is the
 * exact cost, rent included. Only with --send does anything reach the chain,
 * and then only after the simulation passed.
 */
async function run(label: string, tx: Transaction | VersionedTransaction, send: boolean, kp: Keypair): Promise<number> {
  let vtx: VersionedTransaction;
  if (tx instanceof VersionedTransaction) {
    vtx = tx;
  } else {
    tx.feePayer = kp.publicKey;
    tx.recentBlockhash = (await conn.getLatestBlockhash()).blockhash;
    vtx = new VersionedTransaction(tx.compileMessage());
  }
  vtx.sign([kp]);
  const before = await conn.getBalance(kp.publicKey);
  const sim = await conn.simulateTransaction(vtx, { accounts: { addresses: [kp.publicKey.toBase58()], encoding: "base64" } });
  if (sim.value.err) {
    console.log(`  ${label}: simulation FAILED ${JSON.stringify(sim.value.err)}`);
    for (const l of (sim.value.logs ?? []).slice(-4)) console.log(`    ${l}`);
    throw new Error(`${label} would fail; nothing sent`);
  }
  const after = sim.value.accounts?.[0]?.lamports ?? before;
  const cost = before - after;
  if (!send) {
    console.log(`  ${label}: simulation OK, costs ${sol(cost)}`);
    return cost;
  }
  const sig = await conn.sendRawTransaction(vtx.serialize(), { skipPreflight: false, maxRetries: 5 });
  const bh = await conn.getLatestBlockhash();
  const res = await conn.confirmTransaction({ signature: sig, ...bh }, "confirmed");
  if (res.value.err) throw new Error(`${label} failed on chain: ${JSON.stringify(res.value.err)} (${sig})`);
  console.log(`  ${label}: DONE, cost ${sol(cost)}   https://solscan.io/tx/${sig}`);
  return cost;
}

async function setup(send: boolean): Promise<void> {
  const kp = wallet();
  const now = await status();
  console.log(`\n${send ? "CREATING" : "DRY RUN (add --send to create)"}:`);
  let total = 0;
  if (!now.referral) {
    if (now.balance === 0) {
      console.log("  the fee wallet holds 0 SOL; send ~0.02 SOL to it first (Solana network).");
      return;
    }
    const { tx } = await provider.initializeReferralAccountWithName({
      payerPubKey: kp.publicKey, partnerPubKey: kp.publicKey, projectPubKey: JUPITER_PROJECT, name: NAME,
    });
    total += await run("referral account", tx, send, kp);
    /* A dry run cannot simulate the fee accounts: their instruction reads the
       referral account, which does not exist until the step above is sent. */
    if (!send) {
      console.log(`  SOL and USDC fee accounts: simulated after the referral account exists; ~0.00204 SOL each`);
      console.log(`\nestimated total ~${sol(total + 2 * 2_039_280 + 10_000)}; wallet holds ${sol(now.balance)}`);
      return;
    }
  }
  for (const [label, mint] of Object.entries(MINTS)) {
    if (now.fees[label]) continue;
    const { tx } = await provider.initializeReferralTokenAccountV2({ payerPubKey: kp.publicKey, referralAccountPubKey: referralPubKey, mint });
    total += await run(`${label} fee account`, tx, send, kp);
  }
  console.log(`\n${send ? "spent" : "would spend"} ${sol(total)}`);
  if (send) await status();
}

async function claim(send: boolean): Promise<void> {
  const kp = wallet();
  if (!(await exists(referralPubKey))) {
    console.log("no referral account yet; run setup first");
    return;
  }
  const txs = await provider.claimAllV2({ payerPubKey: kp.publicKey, referralAccountPubKey: referralPubKey });
  if (txs.length === 0) {
    console.log("nothing to claim");
    return;
  }
  console.log(`${send ? "CLAIMING" : "DRY RUN (add --send to claim)"}: ${txs.length} transaction(s)`);
  for (const [i, tx] of txs.entries()) await run(`claim ${i + 1}/${txs.length}`, tx, send, kp);
}

const [cmd, ...flags] = process.argv.slice(2);
const send = flags.includes("--send");
const jobs: Record<string, () => Promise<unknown>> = { status, setup: () => setup(send), claim: () => claim(send) };
const job = jobs[cmd ?? "status"];
if (!job) {
  console.log("usage: npm run fees -- status | setup [--send] | claim [--send]");
  process.exit(1);
}
job().catch((e: Error) => {
  console.error(`ERROR: ${e.message}`);
  process.exit(1);
});
