/** Adds its content to the page once and keeps it current itself. */
export type Section = (main: HTMLElement) => void;

// Page sections below the feature list, one file each, one line here in alphabetical order:
// export { mySection } from "./my-section";
export { backupSection } from "./backup-section";
export { badgeSection } from "./badge-section";
export { changelog } from "./changelog";
export { diagnostics } from "./diagnostics-view";
export { exportSection } from "./export-section";
export { importSection } from "./import-section";
export { profilesSection } from "./profiles-section";
export { resetSection } from "./reset-section";
export { safeModeSection } from "./safe-mode-section";
export { shortcutsSection } from "./shortcuts";
export { siteRulesSection } from "./site-rules";
export { syncSection } from "./sync-section";
export { undoToast } from "./toast";
export { usageSection } from "./usage-section";
