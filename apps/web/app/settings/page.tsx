import type { Metadata } from "next";
import { SettingsView } from "@/components/account/settings-view";

export const metadata: Metadata = { title: "Settings — Cipher" };

export default function SettingsPage() {
  return <SettingsView />;
}
