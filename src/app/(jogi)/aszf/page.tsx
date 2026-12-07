import type { Metadata } from "next";
import { LegalPlaceholder } from "@/components/ui/LegalPlaceholder";

export const metadata: Metadata = { title: "Általános Szerződési Feltételek" };

export default function TermsPage() {
  return (
    <LegalPlaceholder
      title="Általános Szerződési Feltételek"
      topics={[
        "A szolgáltató adatai",
        "A heti rendelés menete és a rendelési határidő",
        "Árak, kedvezmények és azok összevonhatatlansága",
        "Fizetés, előre fizetett heti rendelés",
        "Kiszállítás, személyes átvétel, visszaváltható csomagolás",
        "Lemondás, módosítás, panaszkezelés",
      ]}
    />
  );
}
