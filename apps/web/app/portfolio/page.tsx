import type { Metadata } from "next";
import { PortfolioView } from "@/components/account/portfolio-view";

export const metadata: Metadata = { title: "Portfolio — Cipher" };

export default function PortfolioPage() {
  return <PortfolioView />;
}
