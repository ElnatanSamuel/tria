import { memo, type ReactNode } from "react";
import { marked, type Token } from "marked";

// Render an allowlist of tokens as React text. Model output never becomes HTML or a command.
export const Message = memo(function Message({
  text,
  open,
}: {
  text: string;
  open: (path: string) => void;
}) {
  function render(tokens: Token[] = []): ReactNode {
    return tokens.map((t, i) => {
      switch (t.type) {
        case "paragraph":
          return <div key={i}>{render(t.tokens)}</div>;
        case "heading":
          return <h3 key={i}>{render(t.tokens)}</h3>;
        case "text":
          return t.tokens ? render(t.tokens) : t.text;
        case "strong":
          return <strong key={i}>{render(t.tokens)}</strong>;
        case "em":
          return <em key={i}>{render(t.tokens)}</em>;
        case "br":
          return <br key={i} />;
        case "code":
          return <pre key={i}>{t.text}</pre>;
        case "codespan":
          return <code key={i}>{t.text}</code>;
        case "list": {
          const List = t.ordered ? "ol" : "ul";
          return (
            <List key={i}>
              {t.items.map((item: { tokens: Token[] }, j: number) => (
                <li key={j}>{render(item.tokens)}</li>
              ))}
            </List>
          );
        }
        case "link":
          return /^(?!file:)[a-z]+:/i.test(t.href) ? (
            t.raw
          ) : (
            <button
              key={i}
              className="link"
              title={t.href}
              onClick={() => open(t.href)}
            >
              {t.text}
            </button>
          );
        case "table":
          return (
            <div className="table" key={i}>
              <table>
                <tbody>
                  {[t.header, ...t.rows].map((row, j) => (
                    <tr key={j}>
                      {row.map((cell: { tokens: Token[] }, k: number) => (
                        <td key={k}>{render(cell.tokens)}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        case "space":
          return null;
        default:
          return t.raw;
      }
    });
  }
  try {
    return <div className="markdown">{render(marked.lexer(text))}</div>;
  } catch {
    return <div className="body">{text}</div>;
  }
});
