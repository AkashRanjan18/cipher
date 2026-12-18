/**
 * What Sana says about an account that trades REAL money (19 Dec 2026).
 *
 * Her answers were all read from the paper ledger. On a real account that made
 * "cancel my stops" answer "There is no stop loss on SOL to cancel" while
 * Jupiter was still holding one: somebody believes it and walks away. Real
 * orders and real holdings live in the two panels under the ticket, which read
 * the chain and Jupiter, so she sends people there instead of quoting paper.
 */

type RulesAction = "list" | "cancelAll" | "cancelStops" | "cancelTargets";

/** Cancelling moves coins back with a wallet signature, so it is a button. */
export function liveRules(action: RulesAction): string {
  const where = 'Tap "Show my real stop, target and limit orders" under the Buy and Sell buttons';
  return action === "list"
    ? `Your real orders are held by Jupiter, so I can't list them here. ${where}.`
    : `I haven't cancelled anything: your real orders are held by Jupiter and are still waiting. ${where}, then Cancel next to the one you want gone.`;
}

/** Null when the question is about the market, which is the same for everyone. */
export function liveQuery(subject: string): string | null {
  switch (subject) {
    case "position":
    case "equity":
    case "pnl":
      return 'Your real coins, what they are worth and their P&L are under "Real positions", below the Buy and Sell buttons.';
    case "fills":
    case "fees":
      return "I can't read your real trade history from here yet, and I won't quote you the paper one.";
    default:
      return null;
  }
}

/**
 * Nobody's order goes anywhere until the server has said which kind of money
 * this account uses. A check that failed, or had not come back, used to count
 * as "paper", so a real order became a paper one and looked done.
 */
export const MONEY_UNKNOWN =
  "I couldn't check yet whether this account trades real money, so I did nothing. Say it again in a moment.";
