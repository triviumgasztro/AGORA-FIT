/*
 * The sending side, independent of any provider. A transport delivers one rendered message. Until an
 * e-mail provider is approved, the only transport is "preview": it sends nothing and the message stays
 * readable in the admin's notification log. An unknown NOTIFY_TRANSPORT value never falls back to a
 * real send: the messages stay in the outbox with the reason.
 */

export interface OutgoingMessage {
  to: string;
  subject: string;
  text: string;
}

export interface Transport {
  readonly name: string;
  /** true: the message really leaves the system (then one-time links are removed from the outbox). */
  readonly delivers: boolean;
  send(message: OutgoingMessage): Promise<void>;
}

export const previewTransport: Transport = {
  name: "preview",
  delivers: false,
  async send() {
    // Preview mode: nothing is sent anywhere.
  },
};

export type TransportChoice = { ok: true; transport: Transport } | { ok: false; error: string };

export function activeTransport(env: Record<string, string | undefined> = process.env): TransportChoice {
  const chosen = (env.NOTIFY_TRANSPORT ?? "").trim().toLowerCase();
  if (chosen === "" || chosen === "preview") return { ok: true, transport: previewTransport };
  return { ok: false, error: `Nincs jóváhagyott e-mail-szolgáltató („${chosen}”): az értesítés a sorban marad, nem ment ki.` };
}

/** Whether the platform is in Preview notification mode (shown on the admin's screen). */
export const isPreviewMode = (env: Record<string, string | undefined> = process.env) => {
  const c = activeTransport(env);
  return c.ok && !c.transport.delivers;
};
