import type { ReactNode } from 'react';
import { CodeBlock } from './CodeBlock';

interface MarkdownContentProps {
  content: string;
}

/**
 * Renderizador seguro de Markdown en React puro (sin dangerouslySetInnerHTML).
 * Soporta encabezados, párrafos, listas, citas, tablas, código inline y bloques de código.
 */
function renderInline(text: string): ReactNode[] {
  const parts: ReactNode[] = [];
  const pattern = /(\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let keyIndex = 0;

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith('**') && token.endsWith('**')) {
      parts.push(
        <strong key={keyIndex++} className="font-semibold text-[#F5F5F5]">
          {token.slice(2, -2)}
        </strong>,
      );
    } else if (token.startsWith('`') && token.endsWith('`')) {
      parts.push(
        <code
          key={keyIndex++}
          className="font-mono text-[12.5px] px-1.5 py-0.5 rounded bg-[#1F1F1F] text-[#F5F5F5] border border-[#2A2A2A]"
        >
          {token.slice(1, -1)}
        </code>,
      );
    } else if (token.startsWith('*') && token.endsWith('*')) {
      parts.push(
        <em key={keyIndex++} className="italic text-[#D4D4D4]">
          {token.slice(1, -1)}
        </em>,
      );
    }
    lastIndex = pattern.lastIndex;
  }

  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }
  return parts;
}

export function MarkdownContent({ content }: MarkdownContentProps) {
  const segments: Array<
    | { type: 'code'; language: string; value: string }
    | { type: 'text'; value: string }
  > = [];

  const fenceRegex = /```([a-zA-Z0-9_-]*)\n([\s\S]*?)```/g;
  let last = 0;
  let match: RegExpExecArray | null;

  while ((match = fenceRegex.exec(content)) !== null) {
    if (match.index > last) {
      segments.push({ type: 'text', value: content.slice(last, match.index) });
    }
    segments.push({
      type: 'code',
      language: match[1] || 'text',
      value: match[2].replace(/\n$/, ''),
    });
    last = fenceRegex.lastIndex;
  }

  if (last < content.length) {
    segments.push({ type: 'text', value: content.slice(last) });
  }

  return (
    <div className="space-y-3 text-[14.5px] leading-relaxed text-[#D4D4D4]">
      {segments.map((segment, segIdx) => {
        if (segment.type === 'code') {
          return (
            <CodeBlock key={segIdx} language={segment.language} code={segment.value} />
          );
        }

        const lines = segment.value.split('\n');
        const blocks: ReactNode[] = [];
        let i = 0;

        while (i < lines.length) {
          const line = lines[i];
          const trimmed = line.trim();

          if (!trimmed) {
            i += 1;
            continue;
          }

          if (trimmed.startsWith('### ')) {
            blocks.push(
              <h3
                key={`${segIdx}-h3-${i}`}
                className="font-display text-[15px] font-semibold text-[#F5F5F5] pt-2"
              >
                {renderInline(trimmed.slice(4))}
              </h3>,
            );
            i += 1;
            continue;
          }

          if (trimmed.startsWith('## ')) {
            blocks.push(
              <h2
                key={`${segIdx}-h2-${i}`}
                className="font-display text-base font-semibold text-[#F5F5F5] pt-2"
              >
                {renderInline(trimmed.slice(3))}
              </h2>,
            );
            i += 1;
            continue;
          }

          if (trimmed.startsWith('> ')) {
            blocks.push(
              <div
                key={`${segIdx}-quote-${i}`}
                className="px-3.5 py-2.5 rounded-lg bg-[#151515] border border-[#242424] text-[13px] text-[#A3A3A3] leading-relaxed"
              >
                {renderInline(trimmed.slice(2))}
              </div>,
            );
            i += 1;
            continue;
          }

          if (trimmed.startsWith('|') && i + 1 < lines.length && lines[i + 1].trim().startsWith('|')) {
            const tableLines: string[] = [];
            while (i < lines.length && lines[i].trim().startsWith('|')) {
              tableLines.push(lines[i].trim());
              i += 1;
            }
            const parseRow = (row: string) =>
              row
                .split('|')
                .slice(1, -1)
                .map((cell) => cell.trim());
            const headers = parseRow(tableLines[0]);
            const rows = tableLines
              .slice(2)
              .map(parseRow);

            blocks.push(
              <div
                key={`${segIdx}-tbl-${i}`}
                className="overflow-x-auto rounded-lg border border-[#242424] my-2"
              >
                <table className="w-full text-left border-collapse text-[13px]">
                  <thead className="bg-[#151515] text-[#A3A3A3]">
                    <tr>
                      {headers.map((header, hi) => (
                        <th key={hi} className="px-3.5 py-2.5 font-medium border-b border-[#242424]">
                          {renderInline(header)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#242424] bg-[#0D0D0D]">
                    {rows.map((row, ri) => (
                      <tr key={ri}>
                        {row.map((cell, ci) => (
                          <td key={ci} className="px-3.5 py-2.5 text-[#D4D4D4]">
                            {renderInline(cell)}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>,
            );
            continue;
          }

          if (trimmed.startsWith('- ') || trimmed.startsWith('* ')) {
            const items: string[] = [];
            while (
              i < lines.length &&
              (lines[i].trim().startsWith('- ') || lines[i].trim().startsWith('* '))
            ) {
              items.push(lines[i].trim().slice(2));
              i += 1;
            }
            blocks.push(
              <ul key={`${segIdx}-ul-${i}`} className="list-disc pl-5 space-y-1.5 text-[#D4D4D4]">
                {items.map((item, idx) => (
                  <li key={idx}>{renderInline(item)}</li>
                ))}
              </ul>,
            );
            continue;
          }

          if (/^\d+\.\s/.test(trimmed)) {
            const items: string[] = [];
            while (i < lines.length && /^\d+\.\s/.test(lines[i].trim())) {
              items.push(lines[i].trim().replace(/^\d+\.\s/, ''));
              i += 1;
            }
            blocks.push(
              <ol key={`${segIdx}-ol-${i}`} className="list-decimal pl-5 space-y-1.5 text-[#D4D4D4]">
                {items.map((item, idx) => (
                  <li key={idx}>{renderInline(item)}</li>
                ))}
              </ol>,
            );
            continue;
          }

          blocks.push(
            <p key={`${segIdx}-p-${i}`} className="leading-relaxed">
              {renderInline(trimmed)}
            </p>,
          );
          i += 1;
        }

        return <div key={segIdx} className="space-y-3">{blocks}</div>;
      })}
    </div>
  );
}
