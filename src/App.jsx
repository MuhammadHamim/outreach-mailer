import { useEffect, useState } from "react";
import { NavLink, Navigate, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import {
  LayoutDashboard,
  FileUp,
  Mail,
  Paperclip,
  FileText,
  Settings as Cog,
  LogOut,
  Send,
  PenTool,
  GraduationCap,
  PanelLeft,
  Search,
  Moon,
  Sun,
  Monitor,
  Kanban,
} from "lucide-react";
import { api } from "./api.js";
import Credit from "./Credit.jsx";
import { ThemeSwitch, setPref } from "./theme.jsx";
import { fmtTime } from "./ui.jsx";
import CommandPalette from "./CommandPalette.jsx";
import MissedModal from "./MissedModal.jsx";
import Login from "./pages/Login.jsx";
import Dashboard from "./pages/Dashboard.jsx";
import ImportPage from "./pages/Import.jsx";
import Emails from "./pages/Emails.jsx";
import Documents from "./pages/Documents.jsx";
import Resumes from "./pages/Resumes.jsx";
import SettingsPage from "./pages/Settings.jsx";
import Signatures from "./pages/Signatures.jsx";
import Professors from "./pages/Professors.jsx";
import Pipeline from "./pages/Pipeline.jsx";

// Sidebar structure: [group label, [[path, label, icon], ...]]. Settings is pinned to the bottom separately.
const GROUPS = [
  [
    "Workspace",
    [
      ["/", "Dashboard", LayoutDashboard],
      ["/import", "Import", FileUp],
      ["/professors", "Professors", GraduationCap],
      ["/emails", "Emails", Mail],
      ["/pipeline", "Pipeline", Kanban],
    ],
  ],
  [
    "Library",
    [
      ["/documents", "Documents", Paperclip],
      ["/resumes", "Resumes", FileText],
      ["/signatures", "Signatures", PenTool],
    ],
  ],
];
const SETTINGS = ["/settings", "Settings", Cog];
const ALL = [...GROUPS.flatMap(([, items]) => items), SETTINGS]; // Ctrl/Cmd+1..8 jump order
const NARROW = "(min-width: 761px) and (max-width: 1000px)"; // mid-size windows: sidebar is forced to the icon rail
const isDesktop = typeof window !== "undefined" && !!window.desktop;

export default function App() {
  const [authed, setAuthed] = useState(null),
    [hasAuth, setHasAuth] = useState(true),
    [ov, setOv] = useState(null), // /api/overview, refreshed in the background (badge + status bar)
    [palette, setPalette] = useState(false),
    [collapsed, setCollapsed] = useState(() => {
      try {
        return localStorage.getItem("om_sidebar") === "1";
      } catch {
        return false;
      }
    }),
    [narrow, setNarrow] = useState(() => matchMedia(NARROW).matches),
    loc = useLocation(),
    navigate = useNavigate();
  useEffect(() => {
    api
      .get("/api/me")
      .then((r) => {
        setHasAuth(r.auth);
        setAuthed(true);
      })
      .catch(() => setAuthed(false));
    const off = () => setAuthed(false);
    window.addEventListener("unauth", off);
    return () => window.removeEventListener("unauth", off);
  }, []);
  // unread-replies badge on the Emails item: refresh on navigation, window focus and every 30 s
  useEffect(() => {
    if (!authed) return;
    let live = true;
    const poll = () =>
      api
        .get("/api/overview")
        .then((d) => live && setOv(d))
        .catch(() => {});
    poll();
    const t = setInterval(poll, 30000);
    window.addEventListener("focus", poll);
    return () => {
      live = false;
      clearInterval(t);
      window.removeEventListener("focus", poll);
    };
  }, [authed, loc.pathname]);
  useEffect(() => {
    const mq = matchMedia(NARROW),
      f = () => setNarrow(mq.matches);
    mq.addEventListener("change", f);
    return () => mq.removeEventListener("change", f);
  }, []);
  const toggleSidebar = () =>
    setCollapsed((c) => {
      try {
        localStorage.setItem("om_sidebar", c ? "0" : "1");
      } catch {
        /* ignore */
      }
      return !c;
    });
  // Ctrl/Cmd+K opens the command palette; Ctrl/Cmd+\ toggles the sidebar (Ctrl+B is "bold" in the editor); in the desktop app Ctrl/Cmd+1..8 jump between pages
  useEffect(() => {
    const k = (e) => {
      if (e.defaultPrevented || !(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return;
      if (e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPalette((v) => !v);
      } else if (e.key === "\\") {
        e.preventDefault();
        toggleSidebar();
      } else if (isDesktop && /^[1-9]$/.test(e.key)) {
        e.preventDefault();
        navigate(ALL[Number(e.key) - 1][0]);
      }
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [navigate]);
  if (authed === null)
    return (
      <div className="boot">
        <div className="spinner" />
      </div>
    );
  if (!authed) return <Login onDone={() => setAuthed(true)} />;
  const logout = async () => {
    await api.post("/api/logout");
    setAuthed(false);
  };
  const unread = ov?.unreadReplies || 0,
    mod = /Mac/.test(navigator.platform) ? "⌘" : "Ctrl+",
    next = ov?.upcoming?.[0],
    commands = [
      ...ALL.map(([to, label, Icon], i) => ({ id: to, label: `Go to ${label}`, icon: Icon, hint: isDesktop ? `${mod}${i + 1}` : "", run: () => navigate(to) })),
      { id: "sidebar", label: "Toggle sidebar", icon: PanelLeft, hint: `${mod}\\`, run: toggleSidebar },
      { id: "t-dark", label: "Theme: Dark", icon: Moon, run: () => setPref("dark") },
      { id: "t-light", label: "Theme: Light", icon: Sun, run: () => setPref("light") },
      { id: "t-system", label: "Theme: Match system", icon: Monitor, run: () => setPref("system") },
    ];
  const navItem = ([to, label, Icon]) => {
    const n = ALL.findIndex((x) => x[0] === to) + 1;
    return (
      <NavLink
        key={to}
        to={to}
        end={to === "/"}
        className="nav-item"
        title={isDesktop ? `${label} (${/Mac/.test(navigator.platform) ? "⌘" : "Ctrl+"}${n})` : label}
      >
        <Icon size={18} />
        <span className="nav-label">{label}</span>
        {to === "/emails" && unread > 0 && (
          <span className="nav-badge" aria-label={`${unread} unread replies`}>
            {unread > 99 ? "99+" : unread}
          </span>
        )}
      </NavLink>
    );
  };
  return (
    <div className={`app ${collapsed || narrow ? "is-collapsed" : ""} ${narrow ? "is-narrow" : ""}`}>
      <header className="titlebar">
        <button
          className="tb-btn sidebar-toggle"
          onClick={toggleSidebar}
          title="Toggle sidebar (Ctrl+\)"
          aria-label="Toggle sidebar"
          aria-pressed={!collapsed}
        >
          <PanelLeft size={17} />
        </button>
        <div className="brand">
          <span className="logo">
            <Send size={14} />
          </span>
          <span className="brand-name">Outreach Mailer</span>
        </div>
        <div className="tb-spacer" />
        <button className="tb-search" onClick={() => setPalette(true)} title={`Search and commands (${mod}K)`} aria-label="Open command palette">
          <Search size={14} />
          <span>Search or jump to…</span>
          <kbd>{mod}K</kbd>
        </button>
        <div className="tb-spacer" />
        <ThemeSwitch />
      </header>
      <div className="shell">
        <aside className="sidebar">
          <nav aria-label="Main">
            {GROUPS.map(([group, items]) => (
              <div className="nav-group" key={group}>
                <div className="nav-group-label">{group}</div>
                {items.map(navItem)}
              </div>
            ))}
          </nav>
          <div className="sidebar-foot">
            {navItem(SETTINGS)}
            {hasAuth && (
              <button className="nav-item logout" onClick={logout} title="Sign out">
                <LogOut size={18} />
                <span className="nav-label">Sign out</span>
              </button>
            )}
            <Credit />
          </div>
        </aside>
        <MissedModal />
        <main className="main">
          <Routes>
            <Route path="/" element={<Dashboard />} />
            <Route path="/import" element={<ImportPage />} />
            <Route path="/professors" element={<Professors />} />
            <Route path="/emails" element={<Emails />} />
            <Route path="/pipeline" element={<Pipeline />} />
            <Route path="/documents" element={<Documents />} />
            <Route path="/resumes" element={<Resumes />} />
            <Route path="/signatures" element={<Signatures />} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="*" element={<Navigate to="/" />} />
          </Routes>
        </main>
      </div>
      <footer className="statusbar">
        <span className={`sb-item sb-mode ${ov?.mailMode === "dry" ? "dry" : "live"}`} title={ov?.sender ? `Sending as ${ov.sender}` : ""}>
          <i className="sb-dot" />
          {!ov ? "Connecting…" : ov.mailMode === "dry" ? "Dry-run: not sending" : "Live"}
          {ov?.sender && <span className="sb-sender">{ov.sender}</span>}
        </span>
        <span className="sb-spacer" />
        <NavLink to="/emails" className="sb-item">
          Scheduled <b>{ov?.counts?.scheduled || 0}</b>
        </NavLink>
        {next && <span className="sb-item">Next send <b>{fmtTime(next.sendAt, ov?.settings?.tz)}</b></span>}
        <span className="sb-item">
          Sent today <b>{ov?.todaySent ?? 0}</b>
        </span>
        {unread > 0 && (
          <NavLink to="/emails" className="sb-item hot">
            {unread} unread {unread === 1 ? "reply" : "replies"}
          </NavLink>
        )}
      </footer>
      {palette && <CommandPalette commands={commands} onClose={() => setPalette(false)} />}
    </div>
  );
}
