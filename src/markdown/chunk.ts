import { DEFAULT_CHUNK_SIZE } from "../constants";

export interface MarkdownChunk {
  text: string;
  headingContext?: string;
}

export function splitMarkdown(text: string, maxCharacters = DEFAULT_CHUNK_SIZE): MarkdownChunk[] {
  if (text.length === 0) return [{ text: "" }];
  const blocks = splitBlocks(text);
  const chunks: MarkdownChunk[] = [];
  let current = "";
  let currentHeading: string | undefined;
  let chunkHeading: string | undefined;

  const flush = (): void => {
    if (current.length === 0) return;
    chunks.push({ text: current, headingContext: chunkHeading });
    current = "";
    chunkHeading = currentHeading;
  };

  for (const block of blocks) {
    const heading = latestHeading(block);
    if (current.length > 0 && current.length + block.length > maxCharacters) flush();
    if (block.length <= maxCharacters) {
      if (current.length === 0) chunkHeading = currentHeading;
      current += block;
      if (heading) currentHeading = heading;
      continue;
    }

    flush();
    for (let offset = 0; offset < block.length;) {
      const end = safeSliceEnd(block, offset, Math.min(offset + maxCharacters, block.length));
      const part = block.slice(offset, end);
      chunks.push({ text: part, headingContext: currentHeading });
      offset = end;
    }
    if (heading) currentHeading = heading;
  }
  flush();
  return chunks;
}

function splitBlocks(text: string): string[] {
  const parts = text.split(/(\n\n)/);
  const blocks: string[] = [];
  for (let index = 0; index < parts.length; index += 2) {
    const content = parts[index] ?? "";
    const separator = parts[index + 1] ?? "";
    if (content || separator) blocks.push(content + separator);
  }
  return blocks;
}

function safeSliceEnd(text: string, start: number, proposedEnd: number): number {
  if (proposedEnd >= text.length) return text.length;
  const tokenStart = text.lastIndexOf("{{TVP_", proposedEnd);
  const tokenEnd = text.indexOf("}}", tokenStart);
  if (tokenStart >= start && tokenStart < proposedEnd && tokenEnd >= proposedEnd) return tokenEnd + 2;
  const lineBreak = text.lastIndexOf("\n", proposedEnd);
  if (lineBreak > start + (proposedEnd - start) / 2) return lineBreak + 1;
  const space = text.lastIndexOf(" ", proposedEnd);
  return space > start ? space + 1 : proposedEnd;
}

function latestHeading(text: string): string | undefined {
  const headings = Array.from(text.matchAll(/^#{1,6}\s+(.+)$/gm));
  return headings.at(-1)?.[1]?.trim();
}
