import { BodyScreen } from "@/components/body/body-screen";
import { requireUserId } from "@/lib/dal";
import { getBodyView } from "@/lib/providers";

// Reads "now", so it must never be prerendered into a frozen day at build time.
export const dynamic = "force-dynamic";

export default async function BodyPage() {
  const userId = await requireUserId();
  /* The body card needs the weight/composition read only — not the sessions table
     or the readiness pipeline the full view runs. */
  const { date, body } = await getBodyView();
  return <BodyScreen body={body} date={date} userId={userId} />;
}
