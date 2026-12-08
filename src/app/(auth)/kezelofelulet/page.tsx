import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { LogOut } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Notice } from "@/components/ui/Notice";
import { logoutAction } from "@/app/actions/auth";
import { isDatabaseConfigured } from "@/server/db";
import { requireUser } from "@/server/auth/session";

export const metadata: Metadata = { title: "Kezelőfelület" };

/** The kitchen lands here until its own screens are built (stage 4f); admins and trainers have theirs. */
export default async function StaffHomePage() {
  if (!isDatabaseConfigured()) notFound();
  const user = await requireUser("konyha");
  return (
    <div>
      <p className="eyebrow">{user.role === "admin" ? "Adminisztrátor" : user.role === "konyha" ? "Konyha" : "Személyi edző"}</p>
      <h1 className="type-display mt-1 text-ink">
        {user.lastName} {user.firstName}
      </h1>
      <Notice tone="info" title="A kezelőfelület a következő szakaszban készül" className="mt-6">
        {user.role === "admin"
          ? "A bejelentkezés és a jogosultságok már működnek. Az ügyfelek, étrendek, alapanyagárak és kedvezmények kezelése a 4. szakaszban kap felületet."
          : user.role === "konyha"
            ? "A bejelentkezés működik. A gyártási összesítő, az adagolási lista és a címkék a 4. szakaszban kapnak felületet."
            : "A bejelentkezés működik, és csak a hozzád rendelt ügyfelek adataihoz férsz hozzá. Az ügyfélnézet a 4. szakaszban kap felületet."}
      </Notice>
      <form action={logoutAction} className="mt-6">
        <Button type="submit" variant="secondary" className="w-full">
          <LogOut className="size-4" aria-hidden /> Kijelentkezés
        </Button>
      </form>
    </div>
  );
}
