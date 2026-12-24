import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { downloadText } from "../src/options/download";

describe("downloadText", () => {
  let link: { href: string; download: string; click: () => void };
  let clicked: string[];

  beforeEach(() => {
    vi.useFakeTimers();
    clicked = [];
    link = { href: "", download: "", click: () => clicked.push(link.href) };
    vi.stubGlobal("document", { createElement: () => link });
    vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:test-url");
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  test("clicks a link to a blob with the file name", () => {
    downloadText('{"a":1}', "foxtra-settings.json");
    expect(link.href).toBe("blob:test-url");
    expect(link.download).toBe("foxtra-settings.json");
    expect(clicked).toEqual(["blob:test-url"]);
    expect(URL.createObjectURL).toHaveBeenCalledOnce();
  });

  test("revokes the object URL after the click", () => {
    downloadText("{}", "x.json");
    expect(URL.revokeObjectURL).not.toHaveBeenCalled();
    vi.runAllTimers();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:test-url");
  });
});
