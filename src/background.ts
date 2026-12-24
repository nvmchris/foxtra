import type { Feature } from "./core/feature";
import { createRuntime } from "./core/runtime";

const features: Feature[] = [];

// No await above this line: listeners must be added while the script first runs.
const runtime = createRuntime(features);

browser.storage.local.get("enabledFeatures").then(({ enabledFeatures = [] }) => {
  runtime.apply(new Set(enabledFeatures));
});
