import type { ReactNode } from 'react';
import { parseRichText, type Block, type Inline } from '../rich-text';

// React elements built from parsed data: assistant text never becomes HTML.

function inlines(parts: Inline[]): ReactNode[] {
  return parts.map((part, index) => {
    let node: ReactNode = part.text;
    if (part.code) node = <code>{node}</code>;
    if (part.italic) node = <em>{node}</em>;
    if (part.bold) node = <strong>{node}</strong>;
    return <span key={index}>{node}</span>;
  });
}

function block(item: Block, key: number): ReactNode {
  switch (item.type) {
    case 'heading': {
      const Heading = (['h3', 'h4', 'h5'] as const)[item.level - 1];
      return <Heading key={key}>{inlines(item.content)}</Heading>;
    }
    case 'paragraph': return <p key={key}>{inlines(item.content)}</p>;
    case 'list': {
      const List = item.ordered ? 'ol' : 'ul';
      return <List key={key}>{item.items.map((entry, index) => <li key={index}>{inlines(entry)}</li>)}</List>;
    }
    case 'table':
      return (
        <div key={key} className="table-wrap">
          <table>
            {item.header && <thead><tr>{item.header.map((cell, index) => <th key={index}>{inlines(cell)}</th>)}</tr></thead>}
            <tbody>{item.rows.map((cells, row) => <tr key={row}>{cells.map((cell, index) => <td key={index}>{inlines(cell)}</td>)}</tr>)}</tbody>
          </table>
        </div>
      );
    case 'quote': return <blockquote key={key}>{inlines(item.content)}</blockquote>;
    case 'code': return <pre key={key}>{item.text}</pre>;
    case 'rule': return <hr key={key} />;
  }
}

export function RichText({ text }: { text: string }) {
  return <>{parseRichText(text).map(block)}</>;
}
