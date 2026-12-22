import { AccountSync } from "@/components/account-sync";
import { requireUserId } from "@/lib/dal";

/**
 * The signed-in shell. It lives in a route group so the URLs stay /home, /tasks and
 * so on — the (app) folder is invisible in the path.
 *
 * AccountSync belongs here rather than in each page. Mounted per page, every tab
 * switch unmounted and remounted it, and its mount effect pulled the journal and
 * plan again — four network round-trips on every navigation. A layout survives
 * client-side navigation, so the stores bind once per app open and a tab switch
 * only loads the destination page.
 */
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const userId = await requireUserId();
  return (
    <>
      <AccountSync userId={userId} />
      {children}
    </>
  );
}
