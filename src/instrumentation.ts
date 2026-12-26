import type { Instrumentation } from "next";
import { errorReport } from "@/server/ops/error-report";

/*
 * Server errors (H10, 2026-12-26): one masked JSON line per error in the server log (Vercel's log), with no request
 * headers, cookies, body or query string – see src/server/ops/error-report.ts. No external monitoring service is
 * connected: choosing one is a business decision (docs/uzemeltetes-elokeszites.md).
 */
export const onRequestError: Instrumentation.onRequestError = async (err, request, context) => {
  console.error(`[agora-hiba] ${JSON.stringify(errorReport(err, request, context))}`);
};
