import { redirect } from "next/navigation";

/* Launches was renamed Beads on 31 Dec 2026 and moved to /beads; old links
   land there. */
export default function LaunchesPage() {
  redirect("/beads");
}
