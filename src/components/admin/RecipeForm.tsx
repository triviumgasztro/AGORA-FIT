import { AdminForm } from "./AdminForm";
import { Check, Input, NumberInput, Select, TextBox } from "./fields";
import { SLOT_LABEL } from "@/lib/admin-labels";

export interface RecipeValues {
  id?: number;
  name: string;
  slot: keyof typeof SLOT_LABEL;
  description: string;
  preparation: string;
  shelfLifeDays: number | null;
  storageNote: string;
  dietTags: string[];
  active: boolean;
}

export const EMPTY_RECIPE: RecipeValues = { name: "", slot: "ebed", description: "", preparation: "", shelfLifeDays: null, storageNote: "", dietTags: [], active: true };

export function RecipeForm({ value }: { value: RecipeValues }) {
  return (
    <AdminForm op="recipe.save" hidden={value.id ? { id: value.id } : {}} submitLabel={value.id ? "Mentés" : "Recept létrehozása"}>
      <div className="grid gap-3 sm:grid-cols-3">
        <Input label="Megnevezés" name="name" required defaultValue={value.name} className="sm:col-span-2" />
        <Select label="Étkezés" name="slot" defaultValue={value.slot} options={Object.entries(SLOT_LABEL).map(([v, l]) => ({ value: v, label: l }))} />
      </div>
      <TextBox label="Leírás a vendégnek" name="description" defaultValue={value.description} rows={2} />
      <TextBox label="Elkészítés (konyhának)" name="preparation" defaultValue={value.preparation} rows={3} hint="Változása visszavonja a súlyos allergiás értékeléseket." />
      <div className="grid gap-3 sm:grid-cols-3">
        <NumberInput label="Eltarthatóság (nap)" name="shelfLifeDays" defaultValue={value.shelfLifeDays ?? ""} />
        <Input label="Tárolás" name="storageNote" defaultValue={value.storageNote} placeholder="pl. 0–5 °C" />
        <Input label="Étrendtípus-címkék" name="dietTags" defaultValue={value.dietTags.join(", ")} hint="vesszővel elválasztva" />
      </div>
      <Check name="active" defaultChecked={value.active} label="Aktív" />
    </AdminForm>
  );
}
