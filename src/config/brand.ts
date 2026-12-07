/**
 * Brand assets.
 *
 * The original AGORA restaurant logo has not been provided yet, so `logo.dark`
 * and `logo.light` are null and <Logo /> renders a typographic placeholder.
 *
 * When the logo arrives:
 *   1. Copy the files to /public/brand/, e.g.
 *        public/brand/agora-logo.svg        – for light backgrounds
 *        public/brand/agora-logo-light.svg  – for the dark green background
 *      (if only one file exists, use it for both).
 *   2. Set the paths and the logo's natural size (aspect ratio) below.
 * No other code change is needed.
 */
export const BRAND = {
  name: "AGORA",
  productName: "AGORA FIT",
  logo: {
    /** Logo for light (off-white) backgrounds, e.g. "/brand/agora-logo.svg". */
    dark: null as string | null,
    /** Logo for the dark forest-green background, e.g. "/brand/agora-logo-light.svg". */
    light: null as string | null,
    /** Natural size of the file – only the ratio matters. */
    width: 240,
    height: 80,
    alt: "AGORA Étterem és Kávézó",
  },
  colors: {
    forest: "#1A493F",
    cream: "#F4F2EE",
  },
} as const;
