import { LEVEL_SHARES } from "@/lib/account/paper";
import { money } from "@/lib/format";
import type { ReferralSummary } from "@/lib/social/profiles";

/**
 * What your link has earned, level by level (lib/social/referrals.ts).
 *
 * Real and paper sit in separate columns and are never added together: one is
 * money cipher owes you, the other is practice.
 */
const WHO = ["People you brought", "People they brought", "One level further"];

export function ReferralLevels({ referral }: { referral: ReferralSummary }) {
  return (
    <div className="flex flex-col gap-1.5 text-[12px] text-ash">
      <table className="w-full">
        <thead>
          <tr className="text-[11px] text-mute">
            <th className="py-1 text-left font-normal">Who</th>
            <th className="py-1 text-right font-normal">Share</th>
            <th className="py-1 text-right font-normal">People</th>
            <th className="py-1 text-right font-normal">Real</th>
            <th className="py-1 text-right font-normal">Paper</th>
          </tr>
        </thead>
        <tbody>
          {referral.levels.map((l, i) => (
            <tr key={WHO[i]} className="border-t border-line">
              <td className="py-1.5">{WHO[i]}</td>
              <td className="py-1.5 text-right">{Math.round(LEVEL_SHARES[i] * 100)}%</td>
              <td className="py-1.5 text-right">{l.people}</td>
              <td className="py-1.5 text-right text-champagne">{money(l.realEarnedUsd)}</td>
              <td className="py-1.5 text-right">{money(l.paperEarnedUsd)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <span>
        Earned on real trades: <b className="text-champagne">{money(referral.realEarnedUsd)}</b>. Payouts aren&apos;t open yet; this is what you are owed so far.
        {referral.referred ? " You joined with a code: 10% off your fees." : ""}
      </span>
    </div>
  );
}
