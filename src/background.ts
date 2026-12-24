import { type Feature, startFeatures } from "./features";

const features: Feature[] = [];

const { enabledFeatures = [] } = await browser.storage.local.get("enabledFeatures");
await startFeatures(features, new Set(enabledFeatures));
