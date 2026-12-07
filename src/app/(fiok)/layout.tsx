import { AccountProvider } from "@/components/app/AccountButton";
import { Sidebar, TabBar } from "@/components/layout/AppNav";
import { PreviewBanner } from "@/components/layout/PreviewBanner";
import { customer, customerFullName } from "@/data/customer";
import { liveCustomer } from "@/server/auth/session";
import { getMyAccount } from "@/server/dal/customer";

export default async function AccountLayout({ children }: { children: React.ReactNode }) {
  // With a database: the signed-in customer (no session → login page). Each page checks again.
  const live = await liveCustomer();
  const person = live ? await getMyAccount(live.db, live.user) : customer;
  const name = live ? `${person.lastName} ${person.firstName}` : customerFullName;
  const initials = `${person.lastName[0] ?? ""}${person.firstName[0] ?? ""}`;
  return (
    <AccountProvider initials={initials}>
      <div className="flex min-h-dvh">
        <Sidebar customerName={name} initials={initials} live={live !== null} />
        <div className="flex min-w-0 flex-1 flex-col pt-[env(safe-area-inset-top)]">
          <PreviewBanner live={live !== null} />
          <main className="mx-auto w-full max-w-[1120px] flex-1 pb-[calc(96px+env(safe-area-inset-bottom))] lg:pb-16">
            {children}
          </main>
        </div>
        <TabBar />
      </div>
    </AccountProvider>
  );
}
