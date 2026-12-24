export interface Feature {
  id: string;
  start(): void | Promise<void>;
}

/** Starts every enabled feature. One failing feature must not stop the others. */
export async function startFeatures(
  features: Feature[],
  enabledIds: ReadonlySet<string>,
): Promise<string[]> {
  const started: string[] = [];
  for (const feature of features) {
    if (!enabledIds.has(feature.id)) continue;
    try {
      await feature.start();
      started.push(feature.id);
    } catch (error) {
      console.error(`Feature "${feature.id}" failed to start`, error);
    }
  }
  return started;
}
