import { getCurrentUser } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { getDietUploadFileForAdmin } from "@/server/dal/diet-uploads";
import { downloadResponse, notFound } from "@/server/upload-download";

/** The admin downloads an uploaded diet file to review it (0028). Always a download; never opened on the server. */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  const db = getDb();
  const id = Number((await ctx.params).id);
  if (!user || !db || user.role !== "admin" || user.mustChangePassword || !Number.isSafeInteger(id) || id <= 0) return notFound();
  const f = await getDietUploadFileForAdmin(db, user, id);
  return f ? downloadResponse(f) : notFound();
}
