import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { api } from "./api.js";

const cache = new Map();
const showCid = (html = "") => String(html).replace(/src=(["'])(cid:(sig-[a-f0-9]{16}))\1/g, "src=$1/api/images/$3$1");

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
      const available = container.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
      content.style.zoom = 1;
      const required = content.scrollWidth;
      content.style.zoom = available > 0 && required > available ? Math.max(0.4, available / required) : 1;
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(container);
    content.querySelectorAll("img").forEach((image) => image.addEventListener("load", fit));
    return () => observer.disconnect();
  }, [src]);

  return (
    <div ref={box} className={`email-html ${className}`}>
      <div
        ref={inner}
        dangerouslySetInnerHTML={{ __html: src }}
        onClick={(event) => {
          const anchor = event.target.closest && event.target.closest("a");
          if (anchor) {
            event.preventDefault();
            window.open(anchor.href, "_blank", "noopener");
          }
        }}
      />
    </div>
  );
}