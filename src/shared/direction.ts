/**
 * The layout direction of an extension page. `localizePage` sets it from Firefox's own language,
 * never from the web page. CSS with logical properties follows by itself; this is for code.
 */
export const isRtl = (doc: Document = document) => doc.documentElement.dir === "rtl";

const MIRRORED: Record<string, string> = { ArrowLeft: "ArrowRight", ArrowRight: "ArrowLeft" };

/** The key as it would be in a left-to-right layout: right to left swaps Left and Right. */
export const logicalKey = (key: string, rtl = isRtl()) => (rtl ? (MIRRORED[key] ?? key) : key);
