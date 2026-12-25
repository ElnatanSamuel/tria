import { memo, useRef, type ReactNode } from "react";
import { marked, type Token } from "marked";

type ChartSpec = {
  type?: "bar" | "line" | "pie";
  title?: string;
  labels: string[];
  values: number[];
};

function parseChartSpec(raw: string): ChartSpec | null {
  try {
    const d = JSON.parse(raw);
    if (
      !d ||
      !Array.isArray(d.labels) ||
      !Array.isArray(d.values) ||
      !d.labels.length ||
      d.labels.length !== d.values.length
    )
      return null;
    const values = d.values.map(Number);
    if (values.some((n: number) => !Number.isFinite(n))) return null;
    return {
      type: d.type === "line" || d.type === "pie" ? d.type : "bar",
      title: typeof d.title === "string" ? d.title : "",
      labels: d.labels.map(String),
      values,
    };
  } catch {
    return null;
  }
}

function buildChartSvg(spec: ChartSpec): string {
  const w = 480;
  const h = 220;
  const padL = 36;
  const padB = 34;
  const padT = spec.title ? 30 : 14;
  const padR = 16;
  const max = Math.max(1, ...spec.values.map((v) => Math.abs(v)));
  const colors = ["#4ac93b", "#60a5fa", "#f59e0b", "#a78bfa", "#f472b6", "#34d399"];
  const titleEl = spec.title
    ? `<text x="${w / 2}" y="18" text-anchor="middle" fill="#e5e7eb" font-size="13" font-family="sans-serif" font-weight="600">${spec.title.replace(/[<>&]/g, "")}</text>`
    : "";
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;
  let body = "";
  if (spec.type === "pie") {
    const total = spec.values.reduce((a, b) => a + Math.max(0, b), 0) || 1;
    let angle = -Math.PI / 2;
    const cx = 140;
    const cy = h / 2 + 6;
    const r = 72;
    spec.values.forEach((v, i) => {
      const slice = (Math.max(0, v) / total) * Math.PI * 2;
      const x1 = cx + r * Math.cos(angle);
      const y1 = cy + r * Math.sin(angle);
      const x2 = cx + r * Math.cos(angle + slice);
      const y2 = cy + r * Math.sin(angle + slice);
      const large = slice > Math.PI ? 1 : 0;
      const col = colors[i % colors.length];
      body += `<path d="M${cx},${cy} L${x1.toFixed(1)},${y1.toFixed(1)} A${r},${r} 0 ${large},1 ${x2.toFixed(1)},${y2.toFixed(1)} Z" fill="${col}" />`;
      body += `<rect x="245" y="${36 + i * 20}" width="10" height="10" rx="2" fill="${col}" /><text x="262" y="${45 + i * 20}" fill="#d1d5db" font-size="11" font-family="sans-serif">${spec.labels[i].slice(0, 18).replace(/[<>&]/g, "")}: ${v}</text>`;
      angle += slice;
    });
  } else if (spec.type === "line") {
    const pts = spec.values.map((v, i) => {
      const x = padL + (spec.values.length > 1 ? (i / (spec.values.length - 1)) * plotW : plotW / 2);
      const y = padT + plotH - (Math.max(0, v) / max) * plotH;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    });
    body += `<polyline fill="none" stroke="#60a5fa" stroke-width="2.5" points="${pts.join(" ")}" />`;
    spec.values.forEach((v, i) => {
      const [x, y] = pts[i].split(",");
      body += `<circle cx="${x}" cy="${y}" r="4" fill="#93c5fd" />`;
      body += `<text x="${x}" y="${h - 10}" text-anchor="middle" fill="#9ca3af" font-size="10" font-family="sans-serif">${spec.labels[i].slice(0, 10).replace(/[<>&]/g, "")}</text>`;
    });
  } else {
    const step = plotW / spec.values.length;
    const bw = Math.max(10, step * 0.6);
    spec.values.forEach((v, i) => {
      const bh = (Math.max(0, v) / max) * plotH;
      const x = padL + i * step + (step - bw) / 2;
      const y = padT + plotH - bh;
      body += `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${bw.toFixed(1)}" height="${bh.toFixed(1)}" rx="4" fill="${colors[i % colors.length]}" />`;
      body += `<text x="${(x + bw / 2).toFixed(1)}" y="${(y - 4).toFixed(1)}" text-anchor="middle" fill="#d1d5db" font-size="10" font-family="sans-serif">${v}</text>`;
      body += `<text x="${(x + bw / 2).toFixed(1)}" y="${h - 10}" text-anchor="middle" fill="#9ca3af" font-size="10" font-family="sans-serif">${spec.labels[i].slice(0, 10).replace(/[<>&]/g, "")}</text>`;
    });
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" style="background:#14161a;border-radius:8px">${titleEl}${body}</svg>`;
}

function isSafeStaticSvg(raw: string): boolean {
  const s = raw.trim();
  return (
    s.startsWith("<svg") &&
    !/<script\b|<foreignObject\b|\bon[a-z]+\s*=|javascript:/i.test(s)
  );
}

function PreviewImage({
  src,
  alt,
  onOpen,
}: {
  src: string;
  alt: string;
  onOpen?: () => void;
}) {
  const dlg = useRef<HTMLDialogElement>(null);
  return (
    <>
      <button
        type="button"
        aria-label={onOpen ? `Open ${alt} in right pane` : `Zoom ${alt}`}
        title={onOpen ? "Open in right pane" : "Click to zoom"}
        onClick={() => (onOpen ? onOpen() : dlg.current?.showModal())}
        style={{
          background: "none",
          border: 0,
          padding: 0,
          marginTop: 8,
          display: "block",
          maxWidth: "100%",
          cursor: onOpen ? "pointer" : "zoom-in",
        }}
      >
        <img
          src={src}
          alt={alt}
          style={{
            maxWidth: "100%",
            borderRadius: 8,
            display: "block",
          }}
        />
      </button>
      {!onOpen && (
        <dialog
          ref={dlg}
          onClick={() => dlg.current?.close()}
          style={{ padding: 12, background: "#111", border: "1px solid #333", borderRadius: 12, maxWidth: "94vw" }}
        >
          <img src={src} alt={alt} style={{ maxWidth: "90vw", maxHeight: "88vh", display: "block", borderRadius: 8 }} />
        </dialog>
      )}
    </>
  );
}

function isDataImage(href?: string): boolean {
  return Boolean(
    href &&
      /^data:image\/(?:png|jpeg|webp|gif|svg\+xml);base64,[A-Za-z0-9+/=]+$/i.test(
        href,
      ),
  );
}

function isDataVideo(href?: string): boolean {
  return Boolean(
    href &&
      /^data:video\/(?:mp4|webm|quicktime|x-m4v);base64,[A-Za-z0-9+/=]+$/i.test(
        href,
      ),
  );
}

function isHttpsUrl(href?: string): boolean {
  if (!href) return false;
  try {
    return new URL(href).protocol === "https:";
  } catch {
    return false;
  }
}

function isImageUrl(href?: string): boolean {
  return (
    isDataImage(href) ||
    (isHttpsUrl(href) && /\.(?:png|jpe?g|webp|gif|svg)(?:$|\?)/i.test(href || ""))
  );
}

function isVideoUrl(href?: string): boolean {
  return (
    isDataVideo(href) ||
    (isHttpsUrl(href) && /\.(?:mp4|webm|mov|m4v)(?:$|\?)/i.test(href || ""))
  );
}

function isSafeWebUrl(href?: string): boolean {
  if (!href) return false;
  try {
    const u = new URL(href);
    return u.protocol === "https:" || u.protocol === "http:";
  } catch {
    return false;
  }
}

function isLocalUrl(href?: string): boolean {
  if (!href) return false;
  try {
    const u = new URL(href);
    return (
      u.protocol === "http:" &&
      ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname)
    );
  } catch {
    return false;
  }
}

// Render an allowlist of tokens as React text. Model output never becomes HTML or a command.
export const Message = memo(function Message({
  text,
  open,
  openUrl,
  openMedia,
  localOnly = false,
}: {
  text: string;
  open: (path: string) => void;
  openUrl?: (url: string) => void;
  openMedia?: (src: string, label?: string, kind?: "image" | "video") => void;
  localOnly?: boolean;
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
        case "image":
          if (isDataImage(t.href) || (!localOnly && isHttpsUrl(t.href))) {
            return (
              <PreviewImage
                key={i}
                src={t.href}
                alt={t.text || "Preview"}
                onOpen={
                  openMedia
                    ? () => openMedia(t.href, t.text || "Image", "image")
                    : undefined
                }
              />
            );
          }
          if (isSafeWebUrl(t.href)) {
            return (
              <a
                key={i}
                href={t.href}
                target="_blank"
                rel="noopener noreferrer"
                className="link"
                title={t.href}
              >
                {t.text || t.href}
              </a>
            );
          }
          if (t.href && !/^(?!file:)[a-z]+:/i.test(t.href)) {
            return (
              <button
                key={i}
                type="button"
                className="link"
                title={`Open image in right pane: ${t.href}`}
                onClick={() => open(t.href)}
              >
                {t.text || t.href}
              </button>
            );
          }
          return null;
        case "blockquote":
          return (
            <blockquote
              key={i}
              style={{ borderLeft: "2px solid var(--accent)", paddingLeft: 10, margin: "6px 0", opacity: 0.85 }}
            >
              {render(t.tokens)}
            </blockquote>
          );
        case "code": {
          const lang = (t.lang || "").toLowerCase();
          if (lang === "chart" || lang === "json-chart") {
            const spec = parseChartSpec(t.text);
            if (spec) {
              const svgUri =
                "data:image/svg+xml;base64," +
                btoa(unescape(encodeURIComponent(buildChartSvg(spec))));
              return (
                <PreviewImage
                  key={i}
                  src={svgUri}
                  alt={spec.title || "Chart"}
                  onOpen={
                    openMedia
                      ? () => openMedia(svgUri, spec.title || "Chart", "image")
                      : undefined
                  }
                />
              );
            }
          }
          if (lang === "svg" && isSafeStaticSvg(t.text)) {
            const svgUri =
              "data:image/svg+xml;base64," +
              btoa(unescape(encodeURIComponent(t.text.trim())));
            return (
              <PreviewImage
                key={i}
                src={svgUri}
                alt="SVG Diagram"
                onOpen={
                  openMedia
                    ? () => openMedia(svgUri, "SVG Diagram", "image")
                    : undefined
                }
              />
            );
          }
          if (lang === "mermaid") {
            return (
              <div
                key={i}
                style={{
                  margin: "8px 0",
                  padding: "10px 12px",
                  borderRadius: 8,
                  border: "1px solid rgba(255,255,255,0.12)",
                  background: "#14161a",
                }}
              >
                <div style={{ fontSize: 11, opacity: 0.65, marginBottom: 4 }}>
                  Mermaid diagram
                </div>
                <pre style={{ margin: 0 }}>{t.text}</pre>
              </div>
            );
          }
          return <pre key={i}>{t.text}</pre>;
        }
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
          if (isDataVideo(t.href) || (!localOnly && isVideoUrl(t.href))) {
            return (
              <span key={i} style={{ display: "block", marginTop: 8 }}>
                <video
                  controls
                  playsInline
                  src={t.href}
                  style={{ maxWidth: "100%", borderRadius: 8, display: "block", background: "#000" }}
                />
                {openMedia && (
                  <button
                    type="button"
                    className="link"
                    style={{ fontSize: 12, marginTop: 4 }}
                    onClick={() => openMedia(t.href, t.text || "Video", "video")}
                  >
                    Open video in right pane
                  </button>
                )}
              </span>
            );
          }
          if ((isDataImage(t.href) || (!localOnly && isImageUrl(t.href))) && openMedia) {
            return (
              <PreviewImage
                key={i}
                src={t.href}
                alt={t.text || "Image"}
                onOpen={() => openMedia(t.href, t.text || "Image", "image")}
              />
            );
          }
          if (isLocalUrl(t.href) && openUrl) {
            return (
              <button
                key={i}
                className="link"
                title={`Open in side browser: ${t.href}`}
                onClick={() => openUrl(t.href)}
              >
                {t.text || t.href}
              </button>
            );
          }
          return isSafeWebUrl(t.href) ? (
            <a
              key={i}
              href={t.href}
              target="_blank"
              rel="noopener noreferrer"
              className="link"
              title={t.href}
            >
              {t.text || t.href}
            </a>
          ) : /^(?!file:)[a-z]+:/i.test(t.href) ? (
            <span key={i} title={t.href} style={{ opacity: 0.75 }}>
              {t.text || t.href}
            </span>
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
