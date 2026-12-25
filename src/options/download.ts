/** Saves text as a file from a blob link, so no `downloads` permission is needed. Call it from a click. */
export function downloadText(text: string, name: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  // Firefox may still be reading the blob when the click returns.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
