import * as registry from "../registry";
import type { Feature } from "./feature";

/** Every feature, for the background script, options page and popup. */
export const features: Feature[] = Object.values(registry);
