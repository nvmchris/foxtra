import { badgeEnabled, renderBadge } from "./badge";
import { boot } from "./core/boot";
import { features } from "./core/features";
import { answerLocally } from "./core/messaging";
import { watchSetting } from "./core/settings";
import { startActionMenu } from "./popup/action-menu";

// No await above this line: listeners must be added while the script first runs.
const runtime = boot(features);
answerLocally(runtime.onMessage); // Menu actions call `send` from here.
startActionMenu(features);
renderBadge();
watchSetting(badgeEnabled, renderBadge);
// For `npm run measure`: stored settings are applied and every enabled feature has started.
runtime.settled().then(() => performance.mark("foxtra-ready"));
