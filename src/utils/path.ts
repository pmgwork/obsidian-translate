export function isMarkdownPath(path: string): boolean {
  const name = path.split("/").at(-1) ?? "";
  return name.length > 3 && name.toLowerCase().endsWith(".md");
}
