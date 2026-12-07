import { MobileTabBar, MobileTopBar, Sidebar } from "@/components/layout/AppNav";
import { PreviewBanner } from "@/components/layout/PreviewBanner";
import { customer, customerFullName } from "@/data/customer";

export default function AccountLayout({ children }: { children: React.ReactNode }) {
  const initials = `${customer.lastName[0]}${customer.firstName[0]}`;
  return (
    <div className="flex min-h-dvh">
      <Sidebar customerName={customerFullName} initials={initials} />
      <div className="flex min-w-0 flex-1 flex-col">
        <PreviewBanner />
        <MobileTopBar initials={initials} />
        <main className="mx-auto w-full max-w-[1320px] flex-1 px-5 pb-28 pt-8 sm:px-8 lg:px-12 lg:pb-16 lg:pt-12">
          {children}
        </main>
      </div>
      <MobileTabBar />
    </div>
  );
}
