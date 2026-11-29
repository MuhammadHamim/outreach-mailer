import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { api } from "./api.js";

const cache = new Map();
const showCid = (html = "") =>
  String(html).replace(
    /src=(["'])(cid:(sig-[a-f0-9]{16}))\1/g,
    "src=$1/api/images/$3$1",
  );

// The stored HTML is "message, a blank line, signature table (, quoted text)". Split it at the first table so the
// message keeps its normal size and the signature is the only part that is shrunk to fit the pane.
const serialize = (nodes) => {
  const box = document.createElement("div");
  nodes.forEach((n) => box.appendChild(n.cloneNode(true)));
  return box.innerHTML;
};
const hasTable = (n) =>
  n.nodeType === 1 && (n.tagName === "TABLE" || !!n.querySelector("table"));
function splitSignature(src) {
  try {
    const kids = [
      ...new DOMParser().parseFromString(`<body>${src}</body>`, "text/html")
        .body.childNodes,
    ];
    const start = kids.findIndex(hasTable);
    if (start < 0) return { body: "", sig: src, rest: "" };
    let end = start + 1;
    while (
      end < kids.length &&
      (hasTable(kids[end]) ||
        (kids[end].nodeType === 1 &&
          kids[end].tagName === "BR" &&
          hasTable(kids[end + 1] || {})))
    )
      end++;
    // drop the empty line(s) that only separate the message from the signature
    let b = start;
    while (
      b > 0 &&
      ((kids[b - 1].nodeType === 1 && kids[b - 1].tagName === "BR") ||
        (kids[b - 1].nodeType === 3 && !kids[b - 1].textContent.trim()))
    )
      b--;
    return {
      body: serialize(kids.slice(0, b)),
      sig: serialize(kids.slice(start, end)),
      rest: serialize(kids.slice(end)),
    };
  } catch {
    return { body: "", sig: src, rest: "" };
  }
}

export default function EmailHtml({ id, html, className = "" }) {
  const [src, setSrc] = useState(() => showCid(html));
  const box = useRef(null),
    inner = useRef(null);

  useEffect(() => {
    let live = true;
    setSrc(showCid(html));
    if (!/cid:sig-/.test(html || "")) return;
    const key = `${id}:${String(html).length}`;
    if (cache.has(key)) return setSrc(cache.get(key));
    api
      .get(`/api/emails/${id}/thread`)
      .then((thread) => {
        const hydrated = thread.items?.find((item) => item.id === id)?.html;
        if (hydrated) {
          cache.set(key, hydrated);
          if (live) setSrc(hydrated);
        }
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [id, html]);

  useLayoutEffect(() => {
    const container = box.current,
      content = inner.current;
    if (!container || !content) return;
    const fit = () => {
      const style = getComputedStyle(container);
      const available =
        container.clientWidth -
        parseFloat(style.paddingLeft) -
        parseFloat(style.paddingRight);
      content.style.zoom = 1;
      const required = content.scrollWidth;
      content.style.zoom =
        available > 0 && required > available
          ? Math.max(0.4, available / required)
          : 1;
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(container);
    content
      .querySelectorAll("img")
      .forEach((image) => image.addEventListener("load", fit));
    return () => observer.disconnect();
  }, [src]);

  const parts = useMemo(() => splitSignature(src), [src]);
  return (
    <div
      ref={box}
      className={`email-html ${className}`}
      onClick={(event) => {
        const anchor = event.target.closest && event.target.closest("a");
        if (anchor) {
          event.preventDefault();
          window.open(anchor.href, "_blank", "noopener");
        }
      }}
    >
      {parts.body && (
        <div
          className="eh-body"
          dangerouslySetInnerHTML={{ __html: parts.body }}
        />
      )}
      <div className={parts.body ? "eh-sigwrap" : undefined}>
        <div ref={inner} dangerouslySetInnerHTML={{ __html: parts.sig }} />
      </div>
      {parts.rest && (
        <div
          className="eh-rest"
          dangerouslySetInnerHTML={{ __html: parts.rest }}
        />
      )}
    </div>
  );
}
