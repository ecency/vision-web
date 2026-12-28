export function clipboard(str: string) {
  const i = document.createElement("input");
  i.setAttribute("type", "text");
  i.value = str;
  document.body.appendChild(i);
  i.select();
  document.execCommand("Copy");
  // Use `remove()` to avoid `NotFoundError` if the input is already detached
  i.remove();
}

export async function readClipboard(): Promise<string> {
  if (typeof navigator?.clipboard?.readText !== "function") {
    return "";
  }

  try {
    return await navigator.clipboard.readText();
  } catch {
    return "";
  }
}
