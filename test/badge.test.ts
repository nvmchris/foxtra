import { beforeEach, expect, test, vi } from "vitest";
import { badgeEnabled, claimBadge, releaseBadge, renderBadge } from "../src/badge";
import { setSetting } from "../src/core/settings";
import { fakeBrowser } from "./fake-browser";

let fake: ReturnType<typeof fakeBrowser>;
let setBadgeText: ReturnType<typeof vi.fn>;
let setBadgeBackgroundColor: ReturnType<typeof vi.fn>;

beforeEach(() => {
  fake = fakeBrowser();
  setBadgeText = vi.fn(async () => {});
  setBadgeBackgroundColor = vi.fn(async () => {});
  Object.assign(fake.browser, {
    action: { setBadgeText, setBadgeBackgroundColor },
  });
});

/** The text the toolbar shows last. */
const shown = () => setBadgeText.mock.lastCall?.[0].text;

test("the most recent claim is shown and releasing it reveals the one before", async () => {
  await claimBadge("a", { text: "1", color: "#111" });
  await claimBadge("b", { text: "22", color: "#222" });
  expect(shown()).toBe("22");
  expect(setBadgeBackgroundColor).toHaveBeenLastCalledWith({ color: "#222" });
  await releaseBadge("b");
  expect(shown()).toBe("1");
  await releaseBadge("a");
  expect(shown()).toBe("");
});

test("claiming again replaces the text without duplicating the claim", async () => {
  await claimBadge("a", { text: "1", color: "#111" });
  await claimBadge("b", { text: "2", color: "#222" });
  await claimBadge("a", { text: "9", color: "#999" });
  expect(shown()).toBe("9");
  await releaseBadge("a");
  expect(shown()).toBe("2");
  await releaseBadge("b");
  expect(shown()).toBe("");
});

test("the claims survive a suspension of the background page", async () => {
  await claimBadge("a", { text: "5", color: "#555" });
  fake.restart();
  setBadgeText.mockClear();
  await renderBadge();
  expect(shown()).toBe("5");
});

test("a turned-off badge stays empty whatever is claimed", async () => {
  await setSetting(badgeEnabled, false);
  await claimBadge("a", { text: "5", color: "#555" });
  expect(shown()).toBe("");
  await setSetting(badgeEnabled, true);
  await renderBadge();
  expect(shown()).toBe("5");
});

test("text longer than four characters is cut", async () => {
  await claimBadge("a", { text: "123456", color: "#555" });
  expect(shown()).toBe("1234");
});
