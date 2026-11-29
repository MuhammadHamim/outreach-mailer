import { useEffect, useMemo, useRef, useState } from "react";
import { Search } from "lucide-react";

// Ctrl/Cmd+K quick switcher. `commands`: [{ id, label, icon, hint?, run }]
export default function CommandPalette({ commands, onClose }) {
  const [q, setQ] = useState(""),
    [i, setI] = useState(0),
    input = useRef(null),
    listRef = useRef(null);
  const list = useMemo(() => {
    const t = q.trim().toLowerCase();
    return t ? commands.filter((c) => c.label.toLowerCase().includes(t)) : commands;
  }, [q, commands]);
  useEffect(() => {
    input.current?.focus();
  }, []);
  useEffect(() => {
    setI(0);
  }, [q]);
  useEffect(() => {
    listRef.current?.children[i]?.scrollIntoView({ block: "nearest" });
  }, [i]);
  const run = (c) => {
    onClose();
    c.run();
  };
  const key = (e) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setI((x) => Math.min(list.length - 1, x + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setI((x) => Math.max(0, x - 1));
    } else if (e.key === "Enter" && list[i]) {
      e.preventDefault();
      run(list[i]);
    } else if (e.key === "Escape") {
      e.preventDefault();
      onClose();
    }
  };
  return (
    <div className="overlay palette-overlay" onMouseDown={onClose}>
      <div className="palette" role="dialog" aria-label="Command palette" onMouseDown={(e) => e.stopPropagation()}>
        <div className="palette-input">
          <Search size={16} />
          <input ref={input} value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={key} placeholder="Type a page or command…" />
        </div>
        <div className="palette-list" ref={listRef}>
          {list.length === 0 && <div className="palette-empty">No matches</div>}
          {list.map((c, n) => {
            const Icon = c.icon;
            return (
              <button key={c.id} className={`palette-item ${n === i ? "on" : ""}`} onMouseMove={() => setI(n)} onClick={() => run(c)}>
                <Icon size={16} />
                <span>{c.label}</span>
                {c.hint && <kbd>{c.hint}</kbd>}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
