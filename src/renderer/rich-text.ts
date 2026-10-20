// Small Markdown subset for assistant replies (builds, runes, reviews).
// Produces plain data; the renderer turns it into DOM nodes with textContent, never innerHTML.

export type Inline = { text: string; bold?: boolean; italic?: boolean; code?: boolean };
export type Block =
  | { type: 'heading'; level: 1 | 2 | 3; content: Inline[] }
  | { type: 'paragraph'; content: Inline[] }
  | { type: 'list'; ordered: boolean; items: Inline[][] }
  | { type: 'table'; header: Inline[][] | null; rows: Inline[][][] }
  | { type: 'quote'; content: Inline[] }
  | { type: 'code'; text: string }
  | { type: 'rule' };

const inlinePattern = /(\*\*[^*]+\*\*|__[^_]+__|`[^`]+`|\*[^*\s][^*]*\*)/g;

const linkPattern = /\[([^\]]+)\]\((?:https?:\/\/|www\.)[^)\s]*\)/g;

export function parseInline(source: string): Inline[] {
  // Links are shown by their label only; the app does not open arbitrary URLs.
  const raw = source.replace(linkPattern, '$1');
  const parts: Inline[] = [];
  let last = 0;
  for (const match of raw.matchAll(inlinePattern)) {
    const index = match.index ?? 0;
    if (index > last) parts.push({ text: raw.slice(last, index) });
    const token = match[0];
    if (token.startsWith('**') || token.startsWith('__')) parts.push({ text: token.slice(2, -2), bold: true });
    else if (token.startsWith('`')) parts.push({ text: token.slice(1, -1), code: true });
    else parts.push({ text: token.slice(1, -1), italic: true });
    last = index + token.length;
  }
  if (last < raw.length) parts.push({ text: raw.slice(last) });
  return parts.filter(part => part.text.length > 0);
}

const bullet = /^\s*(?:[-*•+])\s+(.*)$/;
const numbered = /^\s*\d+[.)]\s+(.*)$/;
const heading = /^(#{1,6})\s+(.*)$/;
const tableRow = /^\s*\|.*\|\s*$/;
const tableDivider = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;

function cells(line: string): Inline[][] {
  return line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(cell => parseInline(cell.trim()));
}

export function parseRichText(text: string): Block[] {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const blocks: Block[] = [];
  let paragraph: string[] = [];
  const flush = () => {
    if (paragraph.length) blocks.push({ type: 'paragraph', content: parseInline(paragraph.join(' ')) });
    paragraph = [];
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim()) { flush(); continue; }

    if (line.trim().startsWith('```')) {
      flush();
      const code: string[] = [];
      for (i++; i < lines.length && !lines[i].trim().startsWith('```'); i++) code.push(lines[i]);
      blocks.push({ type: 'code', text: code.join('\n') });
      continue;
    }
    if (/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(line)) { flush(); blocks.push({ type: 'rule' }); continue; }

    if (/^\s*>/.test(line)) {
      flush();
      const quoted: string[] = [];
      for (; i < lines.length && /^\s*>/.test(lines[i]); i++) quoted.push(lines[i].replace(/^\s*>\s?/, '').trim());
      i--;
      blocks.push({ type: 'quote', content: parseInline(quoted.filter(Boolean).join(' ')) });
      continue;
    }

    const head = heading.exec(line);
    if (head) {
      flush();
      blocks.push({ type: 'heading', level: Math.min(head[1].length, 3) as 1 | 2 | 3, content: parseInline(head[2].replace(/\s#+\s*$/, '')) });
      continue;
    }

    if (tableRow.test(line)) {
      flush();
      const rows: string[] = [];
      for (; i < lines.length && tableRow.test(lines[i]); i++) rows.push(lines[i]);
      i--;
      const hasHeader = rows.length > 1 && tableDivider.test(rows[1]);
      const body = rows.filter((_, index) => !(hasHeader && index === 1));
      blocks.push({ type: 'table', header: hasHeader ? cells(body[0]) : null, rows: (hasHeader ? body.slice(1) : body).map(cells) });
      continue;
    }

    const ordered = numbered.exec(line);
    const unordered = bullet.exec(line);
    if (ordered || unordered) {
      flush();
      const isOrdered = Boolean(ordered);
      const pattern = isOrdered ? numbered : bullet;
      const items: Inline[][] = [];
      for (; i < lines.length; i++) {
        const item = pattern.exec(lines[i]);
        if (item) items.push(parseInline(item[1]));
        else if (lines[i].trim() && /^\s{2,}/.test(lines[i]) && items.length) items[items.length - 1].push({ text: ' ' }, ...parseInline(lines[i].trim()));
        else break;
      }
      i--;
      blocks.push({ type: 'list', ordered: isOrdered, items });
      continue;
    }

    paragraph.push(line.trim());
  }
  flush();
  return blocks;
}
