import { getDb } from "@/server/db";
import { healthCheck } from "@/server/ops/health";

/*
 * GET /api/health – for an uptime monitor. 200 when the database answers, every migration is applied and the settings
 * are sound; 503 otherwise. Status words only (src/server/ops/health.ts); never cached.
 */
export async function GET() {
  const { status, body } = await healthCheck(getDb());
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}
