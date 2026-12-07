/**
 * Dish photos, keyed by meal id ("<day>-<slot>", e.g. "hetfo-ebed").
 *
 * Put the photos in public/images/meals/ and list them here, e.g.
 *   "hetfo-ebed": "/images/meals/csirkemell-barna-rizs-brokkoli.jpg",
 * Recommended: AGORA's own photos of the dishes as they are actually served
 * (natural daylight, 4:3, at least 1600 px wide). Meals without a photo show a
 * neutral placeholder.
 */
export const MEAL_PHOTOS: Partial<Record<string, string>> = {};
