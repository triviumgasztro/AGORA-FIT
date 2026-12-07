import type { Metadata } from "next";
import { LegalPlaceholder } from "@/components/ui/LegalPlaceholder";

export const metadata: Metadata = { title: "Adatkezelési tájékoztató" };

export default function PrivacyPage() {
  return (
    <LegalPlaceholder
      title="Adatkezelési tájékoztató"
      topics={[
        "Az adatkezelő adatai és elérhetősége",
        "A kezelt személyes adatok köre és célja",
        "Egészségügyi adatok (feltöltött étrend) kezelése kifejezett hozzájárulás alapján",
        "Adatfeldolgozók (tárhely, kiszállítás, fizetés, dokumentumfeldolgozás)",
        "Megőrzési idő",
        "Az érintettek jogai és a jogorvoslat lehetőségei",
      ]}
    />
  );
}
