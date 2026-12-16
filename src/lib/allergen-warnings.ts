/*
 * The "not assessed" cross-contact warning, in one place for the guest, the trainer, the admin and the kitchen.
 * A meal without a recipe (an uploaded or composed diet meal) never had its kitchen process assessed for
 * cross-contact: only its ingredients' own recorded "may contain" entries are known. That is said plainly,
 * never read as "free from".
 */

/** In a guest's or a trainer's warning list (only for a guest with an allergy or intolerance). */
export const UNASSESSED_WARNING = "Keresztszennyeződési kockázat nincs felmérve (nem recepthez kötött étel)";

/** The guest's dish details, for every recipe-less dish. */
export const UNASSESSED_GUEST_TEXT =
  "Ez az étel nem recepthez kötött, ezért a konyhai keresztszennyeződési kockázatát nem mérték fel. A „nyomokban tartalmazhat” sor csak az összetevők rögzített adatait mutatja.";

/** The printed kitchen label (the wording asked for by AGORA, 2026-12-16). */
export const UNASSESSED_LABEL_TEXT = "Keresztszennyeződési kockázat: nincs felmérve (nem recepthez kötött étel).";
