import { MentorScreen } from "@/components/mentor/mentor-screen";
import { getProvider } from "@/lib/providers";
import { randomOpening } from "@/lib/mentor/openings";
import { getMentorChats, getMentorSettings, requireUserId } from "@/lib/dal";
import type { MentorSettingsPayload } from "@/lib/mentor/types";
import { loadMoney } from "@/lib/finance/money-data";
import { buildMoneyView } from "@/lib/finance/view";
import { monthKey } from "@/lib/dates";

// Reads "now", so it must never be prerendered into a frozen day at build time.
export const dynamic = "force-dynamic";

/** The recents log and the sharing switches, read for the first paint.
 *
 *  Read here rather than fetched from the client so a second device does not render
 *  an empty mentor tab and then fill it in a moment later. The same rows the
 *  /api/sync pull will return, from the same DAL functions, so seeding from them and
 *  then pulling cannot disagree about what exists.
 *
 *  A failure is swallowed rather than raised: the mentor tab is usable with no
 *  server-side history at all, since the local record still holds everything on
 *  this device, and a database problem should not be an error page. The screen
 *  treats a null as "nothing to seed" and falls back to pulling. */
async function loadMentorHistory(userId: string): Promise<{
  chats: unknown[];
  settings: MentorSettingsPayload | null;
} | null> {
  try {
    const [rows, settings] = await Promise.all([
      getMentorChats(userId, 50),
      getMentorSettings(userId),
    ]);
    return {
      chats: rows.map((c) => ({
        clientId: c.clientId,
        title: c.title,
        updatedAt: c.updatedAt,
        turns: c.turns.map((t) => ({
          clientId: t.clientId,
          role: t.role,
          text: t.text,
          updatedAt: t.updatedAt,
        })),
      })),
      /* Null when nothing was ever written, which the client reads as "you decide"
         rather than as "off". See getMentorSettings. */
      settings: settings
        ? {
            shareNotes: settings.shareNotes,
            shareEvents: settings.shareEvents,
            updatedAt: settings.updatedAt.toISOString(),
          }
        : null,
    };
  } catch {
    /* Not a crash worth showing the user: their own chats are still on this device,
       and a mentor tab that renders is better than one that errors. The pull will
       try again a moment after first paint. */
    return null;
  }
}

export default async function MentorPage() {
  const userId = await requireUserId();
  const month = monthKey(new Date());

  /* The whole view rather than just the date: the brief is computed on the client
     from the same readings the other tabs show, so passing the view keeps the
     provider seam in one place.

     The view, the ledger and the recents log are independent reads. They used to
     run one after the other, so the tab waited on the sum of three round-trips;
     run together it waits on the slowest. A ledger read that throws resolves to
     null, leaving the empty month below rather than failing the tab. */
  const [view, moneyData, history] = await Promise.all([
    getProvider().getToday(),
    loadMoney(userId, month).catch(() => null),
    loadMentorHistory(userId),
  ]);

  /* Chosen here, on the server, for the reason given in @/lib/mentor/openings.
     The screen is a client component and would otherwise roll its own dice
     after paint, swapping the line the reader had already started reading. */
  const opening = randomOpening();

  /* An empty month, not an invented one: the mentor is told whether the figures are
     real, and when no bank is linked there are simply none. */
  let money = buildMoneyView([], month);
  let moneyIsReal = false;
  if (moneyData?.linked && moneyData.view) {
    money = moneyData.view;
    moneyIsReal = true;
  }

  return (
    <MentorScreen
      view={view}
      opening={opening}
      money={money}
      moneyIsReal={moneyIsReal}
      initialChats={history?.chats ?? null}
      initialSettings={history?.settings ?? null}
      userId={userId}
    />
  );
}
