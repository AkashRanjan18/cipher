import type { Metadata } from "next";
/* The profile layout (31 Dec 2026). The earlier page, HomeView in
   components/home/home-view.tsx, is kept and can be put back here. */
import { ProfileHome } from "@/components/home/profile-home";

export const metadata: Metadata = { title: "Home — Cipher" };

export default function HomePage() {
  return <ProfileHome />;
}
