import type { Metadata } from "next";
import { HistoryView } from "@/components/account/history-view";

export const metadata: Metadata = { title: "History — Cipher" };

export default function HistoryPage() {
  return <HistoryView />;
}
