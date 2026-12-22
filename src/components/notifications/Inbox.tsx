import { BellOff } from "lucide-react";
import { markNotificationsReadAction } from "@/app/actions/inbox";
import type { InboxItem } from "@/server/dal/notifications";
import { cn } from "@/lib/cn";

const when = new Intl.DateTimeFormat("hu-HU", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Budapest" });

/**
 * The in-app inbox (0022): the signed-in user's own notifications – the same text an e-mail would carry, plus the
 * staff and kitchen notices that are never e-mailed. Marking read works without JavaScript (a server action form).
 */
export function Inbox({ items, unread, empty = "Még nincs értesítésed." }: { items: InboxItem[]; unread: number; empty?: string }) {
  if (items.length === 0)
    return (
      <p className="flex items-center gap-2 rounded-[var(--radius-card)] border border-sand-200 bg-paper px-4 py-6 text-[14px] text-muted" data-inbox-empty>
        <BellOff className="size-4" aria-hidden /> {empty}
      </p>
    );
  return (
    <div className="flex flex-col gap-3" data-inbox>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[13.5px] text-ink-soft" data-inbox-unread={unread}>
          {unread > 0 ? `${unread} olvasatlan` : "Minden értesítést elolvastál."}
        </p>
        {unread > 0 && (
          <form action={markNotificationsReadAction}>
            <input type="hidden" name="ids" value="all" />
            <button type="submit" className="press text-[13.5px] font-medium text-forest-800 underline underline-offset-2">
              Mind olvasott
            </button>
          </form>
        )}
      </div>
      <ul className="flex flex-col gap-2.5">
        {items.map((n) => (
          <li
            key={n.id}
            className={cn("rounded-[var(--radius-card)] border bg-paper p-4", n.read ? "border-sand-200" : "border-forest-800/30 bg-white")}
            data-inbox-item={n.event}
            data-inbox-read={n.read ? "1" : "0"}
          >
            <p className="flex flex-wrap items-center gap-x-2 text-[12px] text-muted">
              {!n.read && <span className="size-2 rounded-full bg-forest-800" aria-hidden />}
              <span className="font-medium tracking-wide uppercase">{n.eventLabel}</span>
              <span>· {when.format(n.createdAt)}</span>
              {!n.read && <span className="sr-only">(olvasatlan)</span>}
            </p>
            <h2 className="mt-1 text-[15px] font-semibold text-ink">{n.subject}</h2>
            <p className="mt-1 text-[13.5px] leading-relaxed whitespace-pre-line text-ink-soft">{n.text}</p>
            {!n.read && (
              <form action={markNotificationsReadAction} className="mt-2">
                <input type="hidden" name="ids" value={n.id} />
                <button type="submit" className="press text-[13px] font-medium text-forest-800 underline underline-offset-2">
                  Olvasottnak jelölöm
                </button>
              </form>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
