import type { Metadata } from "next";
import { PageTitle, Section } from "@/components/admin/fields";
import { EMPTY_RECIPE, RecipeForm } from "@/components/admin/RecipeForm";
import { liveAdmin } from "@/server/auth/session";

export const metadata: Metadata = { title: "Új recept" };

export default async function NewRecipePage() {
  await liveAdmin();
  return (
    <>
      <PageTitle eyebrow="Receptek" title="Új recept" />
      <Section title="Adatok" description="A recept piszkozatként jön létre. Összetevőket a mentés után adhatsz hozzá.">
        <RecipeForm value={EMPTY_RECIPE} />
      </Section>
    </>
  );
}
