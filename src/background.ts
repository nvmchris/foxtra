import { badgeEnabled, renderBadge } from "./badge";
import { boot } from "./core/boot";
import { features } from "./core/features";
import { watchSetting } from "./core/settings";

// No await above this line: listeners must be added while the script first runs.
boot(features);
renderBadge();
watchSetting(badgeEnabled, renderBadge);
