/**
 * Brand assets.
 *
 * Original AGORA restaurant logo files (supplied by the restaurant, unchanged):
 *   public/brand/agora-logo.png        – forest green (#1A493F), for light backgrounds
 *   public/brand/agora-logo-light.png  – white version, for the dark green background
 *
 * The *-trimmed.png files are pixel-identical crops of the originals with only
 * the empty transparent margin removed, so the logo lines up with the layout.
 * Proportions and colours are untouched.
 *
 * To replace the logo later (e.g. with an SVG), update the paths and the
 * natural size below – no other code change is needed. Set both paths to null
 * to fall back to the typographic placeholder.
 */
export const BRAND = {
  name: "AGORA",
  productName: "AGORA FIT",
  logo: {
    /** Logo for light (off-white) backgrounds. */
    dark: "/brand/agora-logo-trimmed.png" as string | null,
    /** Logo for the dark forest-green background. */
    light: "/brand/agora-logo-light-trimmed.png" as string | null,
    /** Natural pixel size of the files above – used for the aspect ratio. */
    width: 3278,
    height: 1000,
    /**
     * Where the baseline of the "AGORA" letters sits, as a share of the logo
     * height (the tagline and the swash of the R hang below it). The "FIT"
     * mark is aligned to this line.
     */
    wordmarkBaseline: 0.72,
    /** The logo already contains "Étterem és Kávézó". */
    includesTagline: true,
    alt: "AGORA Étterem és Kávézó",
  },
  colors: {
    forest: "#1A493F",
    cream: "#F4F2EE",
  },
} as const;

export const hasOriginalLogo = Boolean(BRAND.logo.dark);
