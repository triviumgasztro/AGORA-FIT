import type { Metadata } from "next";
import { PageTitle, Section } from "@/components/admin/fields";
import { EMPTY_INGREDIENT, IngredientForm } from "@/components/admin/IngredientForm";
import { liveAdmin } from "@/server/auth/session";

export const metadata: Metadata = { title: "Új alapanyag" };

export default async function NewIngredientPage() {
  await liveAdmin();
  return (
    <>
      <PageTitle eyebrow="Alapanyagok" title="Új alapanyag" />
      <Section title="Adatok">
        <IngredientForm value={EMPTY_INGREDIENT} />
      </Section>
    </>
  );
}
