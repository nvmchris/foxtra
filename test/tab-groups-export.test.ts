import { expect, test, vi } from "vitest";
import { copyGroup } from "../src/features/tab-groups-export";

const tabs = [{ title: "A", url: "https://a.test/" }];

test("copies Markdown with the group name", async () => {
  const writeText = vi.fn(async (_text: string) => {});
  vi.stubGlobal("navigator", { clipboard: { writeText } });
  await copyGroup("Work", tabs, "markdown");
  expect(writeText).toHaveBeenCalledWith("# Work\n\n- [A](https://a.test/)");
});

test("copies HTML with the group name", async () => {
  const write = vi.fn(async (_items: { data: Record<string, Blob> }[]) => {});
  vi.stubGlobal("navigator", { clipboard: { write } });
  vi.stubGlobal(
    "ClipboardItem",
    class {
      constructor(public data: Record<string, Blob>) {}
    },
  );
  await copyGroup("Work", tabs, "html");
  const [[item]] = write.mock.calls[0];
  expect(await item.data["text/plain"].text()).toContain("<h1>Work</h1>");
});
