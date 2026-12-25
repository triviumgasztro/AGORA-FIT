import { getCurrentUser } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { getMyDietUploadFile } from "@/server/dal/diet-uploads";
import { downloadResponse, notFound } from "@/server/upload-download";

/** The guest downloads one of their own uploaded diet files (0028). Anyone else gets 404 – the database decides. */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  const db = getDb();
  const id = Number((await ctx.params).id);
  if (!user || !db || user.role !== "ugyfel" || user.mustChangePassword || !Number.isSafeInteger(id) || id <= 0) return notFound();
  const f = await getMyDietUploadFile(db, user, id);
  return f ? downloadResponse(f) : notFound();
}
