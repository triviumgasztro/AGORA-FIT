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
        <main className="mx-auto w-full max-w-[1280px] flex-1 px-4 pb-28 pt-5 sm:px-6 lg:px-10 lg:pb-12 lg:pt-8">
          {children}
        </main>
      </div>
      <MobileTabBar />
    </div>
  );
}
