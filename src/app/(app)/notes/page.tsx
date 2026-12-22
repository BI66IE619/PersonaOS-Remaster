import { NotesScreen } from "@/components/notes/notes-screen";
import { getTodayDate } from "@/lib/providers";

// Reads "now", so it must never be prerendered into a frozen day at build time.
export const dynamic = "force-dynamic";

export default async function NotesPage() {
  /* Notes needs only the day key; asking the full provider for it read 120 days
     of health rows for a date the notes store already knows how to use. */
  const today = await getTodayDate();
  return <NotesScreen today={today} />;
}
