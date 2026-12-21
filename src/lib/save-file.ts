/** Hands a file built in the browser to the person as a download. */
export function saveFile(name: string, content: string | Uint8Array<ArrayBuffer>, type: string): void {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([content], { type }));
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  // The browser reads the address after the click, so it is released a little later.
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
