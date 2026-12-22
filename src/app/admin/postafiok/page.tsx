import type { Metadata } from "next";
import { PageTitle } from "@/components/admin/fields";
import { Inbox } from "@/components/notifications/Inbox";
import { liveAdmin } from "@/server/auth/session";
import { listMyNotifications } from "@/server/dal/notifications";

export const metadata: Metadata = { title: "Postafiók" };

/** The admin's own notices: new orders and allergy clashes to decide on. (Every outgoing message: Értesítések.) */
export default async function AdminInboxPage() {
  const { db, user } = await liveAdmin();
  const inbox = await listMyNotifications(db, user);
  return (
    <>
      <PageTitle eyebrow="Értesítések" title="Postafiók" />
      <div className="max-w-3xl">
        <Inbox items={inbox.items} unread={inbox.unread} empty="Nincs neked szóló értesítés." />
      </div>
    </>
  );
}
