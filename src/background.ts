import { boot } from "./core/boot";
import type { Feature } from "./core/feature";

const features: Feature[] = [];

// No await above this line: listeners must be added while the script first runs.
boot(features);
