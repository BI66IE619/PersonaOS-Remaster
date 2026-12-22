import { TodayPage } from "@/components/today-page";
import { getProvider } from "@/lib/providers";

// Reads "now", so it must never be prerendered into a frozen day at build time.
export const dynamic = "force-dynamic";

export default async function VitalsPage() {
  const view = await getProvider().getToday();
  return <TodayPage view={view} />;
}
