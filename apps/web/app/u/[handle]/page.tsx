import type { Metadata } from "next";
import { ProfileView } from "@/components/social/profile-view";
import { TraderProfile } from "@/components/people/trader-profile";
import { demoTrader } from "@/lib/people/demo";

/**
 * A trader's public page: cipherlabs.trade/u/<handle>. A demo trader (localhost
 * only, lib/people/demo.ts) is drawn from its record; everyone else is a real
 * user, loaded by ProfileView from the server.
 */

export async function generateMetadata({ params }: { params: Promise<{ handle: string }> }): Promise<Metadata> {
  const { handle } = await params;
  return { title: `@${handle.toLowerCase()} on Cipher` };
}

export default async function Profile({ params }: { params: Promise<{ handle: string }> }) {
  const { handle } = await params;
  const demo = demoTrader(handle.toLowerCase());
  return demo ? <TraderProfile t={demo} /> : <ProfileView handle={handle.toLowerCase()} />;
}
