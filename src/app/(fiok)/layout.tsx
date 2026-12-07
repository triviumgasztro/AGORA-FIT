import { Sidebar, TabBar } from "@/components/layout/AppNav";
import { PreviewBanner } from "@/components/layout/PreviewBanner";
import { customer, customerFullName } from "@/data/customer";

export default function AccountLayout({ children }: { children: React.ReactNode }) {
  const initials = `${customer.lastName[0]}${customer.firstName[0]}`;
  return (
    <div className="flex min-h-dvh">
      <Sidebar customerName={customerFullName} initials={initials} />
      <div className="flex min-w-0 flex-1 flex-col pt-[env(safe-area-inset-top)]">
        <PreviewBanner />
        <main className="mx-auto w-full max-w-[1120px] flex-1 pb-[calc(96px+env(safe-area-inset-bottom))] lg:pb-16">
          {children}
        </main>
      </div>
      <TabBar />
    </div>
  );
}
