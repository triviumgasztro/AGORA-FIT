import { AdminForm } from "./AdminForm";
import { Check, Input, NumberInput, Select } from "./fields";
import { ALLERGENS, type Allergen } from "@/server/db/schema";
import { ALLERGEN_LABEL, dec } from "@/lib/admin-labels";

export interface IngredientValues {
  id?: number;
  slug: string;
  name: string;
  unit: "g" | "ml";
  category: string;
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  pieceWeight: number | null;
  purchasePricePerKg: number | null;
  yieldFactor: number;
  allergens: Allergen[] | null;
  amountBasis: "kesz" | "nyers";
  standalone: boolean;
  dietTags: string[];
  active: boolean;
}

export const EMPTY_INGREDIENT: IngredientValues = {
  slug: "",
  name: "",
  unit: "g",
  category: "",
  kcal: 0,
  protein: 0,
  carbs: 0,
  fat: 0,
  pieceWeight: null,
  purchasePricePerKg: null,
  yieldFactor: 1,
  allergens: null,
  amountBasis: "kesz",
  standalone: false,
  dietTags: [],
  active: true,
};

/** Create / edit an ingredient. Allergen data is explicit: "not filled in" is different from "contains none". */
export function IngredientForm({ value }: { value: IngredientValues }) {
  return (
    <AdminForm op="ingredient.save" hidden={value.id ? { id: value.id } : {}} submitLabel={value.id ? "Mentés" : "Alapanyag létrehozása"}>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Input label="Megnevezés" name="name" required defaultValue={value.name} className="sm:col-span-2" />
        <Input
          label="Azonosító"
          name="slug"
          defaultValue={value.slug}
          placeholder="a névből készül"
          pattern="[a-z0-9_]{2,60}"
          hint="kisbetű, szám, aláhúzás"
        />
        <Input label="Kategória" name="category" defaultValue={value.category} placeholder="pl. hús, köret" />
      </div>
      <fieldset className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <legend className="mb-2 text-[13px] font-semibold text-ink">Tápérték 100 g-ra / 100 ml-re</legend>
        <Select label="Mértékegység" name="unit" defaultValue={value.unit} options={[{ value: "g", label: "gramm" }, { value: "ml", label: "milliliter" }]} />
        <NumberInput label="Energia (kcal)" name="kcal" required defaultValue={dec(value.kcal, 2)} />
        <NumberInput label="Fehérje (g)" name="protein" required defaultValue={dec(value.protein, 2)} />
        <NumberInput label="Szénhidrát (g)" name="carbs" required defaultValue={dec(value.carbs, 2)} />
        <NumberInput label="Zsír (g)" name="fat" required defaultValue={dec(value.fat, 2)} />
        <NumberInput label="Darabsúly (g)" name="pieceWeight" defaultValue={dec(value.pieceWeight, 2)} hint="ha darabra adagoljuk" />
      </fieldset>
      <fieldset className="grid gap-3 sm:grid-cols-3">
        <legend className="mb-2 text-[13px] font-semibold text-ink">Beszerzés és adagolás</legend>
        <NumberInput label="Nettó beszerzési ár (Ft / kg vagy l)" name="purchasePricePerKg" defaultValue={dec(value.purchasePricePerKg, 2)} hint="üresen: még nincs ára" />
        <NumberInput label="Kihozatal" name="yieldFactor" required defaultValue={dec(value.yieldFactor, 3)} hint="1 kg (l) beszerzésből ennyi kerül az adagba, a recept súlyalapja (kész / nyers) szerint – pl. 0,75 tisztítás után, 2,5 főtt rizs" />
        <Select
          label="A grammok jelentése"
          name="amountBasis"
          defaultValue={value.amountBasis}
          options={[{ value: "kesz", label: "kész (elkészített) súly" }, { value: "nyers", label: "nyers súly" }]}
        />
      </fieldset>
      <fieldset className="rounded-[10px] border border-sand-200 bg-white p-4">
        <legend className="px-1 text-[13px] font-semibold text-ink">Allergének (összetevőként tartalmazza)</legend>
        <Check
          name="allergensFilled"
          defaultChecked={value.allergens !== null}
          label="Az allergénadat ki van töltve"
          hint="Ha nincs bejelölve, az alapanyag allergénadata hiányzik: amíg így van, recept nem hagyható jóvá vele. A „nem tartalmaz semmit” is kitöltött adat."
        />
        <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {ALLERGENS.map((a) => (
            <Check key={a} name="allergens" value={a} defaultChecked={value.allergens?.includes(a) ?? false} label={ALLERGEN_LABEL[a]} />
          ))}
        </div>
      </fieldset>
      <div className="grid gap-3 sm:grid-cols-2">
        <Input label="Étrendtípus-címkék" name="dietTags" defaultValue={value.dietTags.join(", ")} placeholder="pl. vegetáriánus, laktózmentes összetevő" hint="vesszővel elválasztva" />
        <div className="flex flex-col justify-center gap-2">
          <Check name="standalone" defaultChecked={value.standalone} label="Önállóan használható komponens" hint="edző vagy MI összeállított ételbe teheti (pl. rizs, csirkemell)" />
          <Check name="active" defaultChecked={value.active} label="Aktív" />
        </div>
      </div>
    </AdminForm>
  );
}
