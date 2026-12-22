import type { Metadata } from "next";
import { PageTitle } from "@/components/admin/fields";
import { Inbox } from "@/components/notifications/Inbox";
import { liveTrainer } from "@/server/auth/session";
import { listMyNotifications } from "@/server/dal/notifications";

export const metadata: Metadata = { title: "Értesítések" };

/** The trainer's notifications: new guests, withdrawn dishes in their diets. */
export default async function TrainerInboxPage() {
  const { db, user } = await liveTrainer();
  const inbox = await listMyNotifications(db, user);
  return (
    <>
      <PageTitle eyebrow="Edzői felület" title="Értesítések" />
      <div className="max-w-3xl">
        <Inbox items={inbox.items} unread={inbox.unread} />
      </div>
    </>
  );
}
