import { useEffect, useState } from "react";
import {
  FolderOpen,
  HardDrive,
  HardDriveDownload,
  History,
  Info,
  Mail,
  Palette,
  Send,
  Paperclip,
} from "lucide-react";
import { api } from "../api.js";
import { Field, Toggle, useLoad, useToast } from "../ui.jsx";
import Credit from "../Credit.jsx";
import EmailAccount from "./EmailAccount.jsx";
import { ThemeSwitch } from "../theme.jsx";
import { adaptSignature } from "../signatureTemplates";
import QuickRepliesSettings from "../QuickRepliesSettings.jsx";

function StoragePanel() {
  const [i, setI] = useState(null),
    toast = useToast(),
    d = window.desktop;
  const load = () => d.info().then(setI);
  useEffect(() => {
    load();
  }, []); // eslint-disable-line
  const act = (fn, ok) => async () => {
    try {
      const r = await fn();
      if (ok && r !== null) toast(ok);
      await load();
    } catch (e) {
      toast(
        e.message.replace(
          /^Error invoking remote method '[^']+': (Error: )?/,
          "",
        ),
        "err",
      );
    }
  };
  if (!i) return null;
  const when = i.lastBackup ? new Date(i.lastBackup).toLocaleString() : "never";
  return (
    <section className="card pad">
      <h3>Storage &amp; backup</h3>
      <span className="lbl">
        Data folder (emails, documents, settings and the Resume folder)
      </span>
      <div className="path-row">
        <code title={i.dataDir}>{i.dataDir}</code>
      </div>
      <div className="btn-row">
        <button className="btn" onClick={act(d.chooseDataDir)}>
          <FolderOpen size={16} /> Change folder…
        </button>
        <button className="btn" onClick={act(d.openDataDir)}>
          Open
        </button>
        <button className="btn" onClick={act(d.openResumeDir)}>
          Open Resume folder
        </button>
      </div>
      <p className="hint">
        Tip: pick a folder inside OneDrive or another synced folder to get an
        automatic off-site copy.
      </p>
      <span className="lbl" style={{ marginTop: 14 }}>
        Backup folder
      </span>
      <div className="path-row">
        <code title={i.backupDir}>{i.backupDir || "Not chosen yet"}</code>
      </div>
      <div className="btn-row">
        <button
          className="btn"
          onClick={act(d.chooseBackupDir, "Backup folder saved")}
        >
          <FolderOpen size={16} /> Choose…
        </button>
        <button
          className="btn primary"
          disabled={!i.backupDir}
          onClick={act(d.backupNow, "Backup saved")}
        >
          <HardDriveDownload size={16} /> Back up now
        </button>
        <button className="btn" onClick={act(d.restore)}>
          <History size={16} /> Restore…
        </button>
        {i.backupDir && (
          <button className="btn" onClick={act(d.openBackupDir)}>
            Open
          </button>
        )}
      </div>
      <p className="hint">
        Last backup: {when}. With a backup folder set, the app also backs up
        automatically about once a day and keeps the newest 30 copies. The
        install folder is chosen when you run the installer.
      </p>
    </section>
  );
}

const ZONES = [
  "Asia/Shanghai",
  "Asia/Dhaka",
  "Asia/Tokyo",
  "Asia/Singapore",
  "Europe/London",
  "America/New_York",
  "UTC",
];

export default function Settings() {
  const [s, reload] = useLoad(() => api.get("/api/settings"));
  const [form, setForm] = useState(null),
    [tab, setTab] = useState("account");
  const toast = useToast();
  const [sigs, setSigs] = useState([]),
    [docs, setDocs] = useState([]),
    [tpls, setTpls] = useState([]);
  useEffect(() => {
    if (s) setForm(s);
  }, [s]);
  useEffect(() => {
    api
      .get("/api/signatures")
      .then(setSigs)
      .catch(() => {});
    api
      .get("/api/documents")
      .then(setDocs)
      .catch(() => {});
    api
      .get("/api/followup-templates")
      .then((r) => setTpls(r.items || []))
      .catch(() => {});
  }, []);
  if (!form)
    return (
      <div className="page">
        <div className="spinner" />
      </div>
    );
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  const saveAll = async () => {
    const sigId =
      form.autoFollowUpSignatureId ??
      (sigs.length ? (sigs.find((x) => x.isDefault)?.id ?? "") : null);
    await api.put("/api/settings", { ...form, autoFollowUpSignatureId: sigId });
    const sig = sigs.find((x) => x.id === sigId);
    if (sig)
      await api.put("/api/auto-followups/signature", {
        id: sig.id,
        html: adaptSignature(sig).html,
      });
  };
  const save = async () => {
    try {
      await saveAll();
      toast("Settings saved");
      reload();
    } catch (e) {
      toast(e.message, "err");
    }
  };
  const runNow = async () => {
    try {
      await saveAll();
      const r = await api.post("/api/auto-followups/run");
      toast(
        r.created
          ? `${r.created} follow-up${r.created > 1 ? "s" : ""} ${r.mode === "scheduled" ? "scheduled" : "created as drafts"}`
          : "Nobody needs a follow-up right now",
      );
    } catch (e) {
      toast(e.message, "err");
    }
  };
  const TABS = [
    ["account", "Email account", Mail],
    ["sending", "Sending", Send],
    ["appearance", "Appearance", Palette],
    ...(window.desktop ? [["storage", "Storage & backup", HardDrive]] : []),
    ["about", "About", Info],
  ];
  // preferences layout: section list on the left, the chosen section on the right (all stay mounted so unsaved input survives switching)
  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1>Settings</h1>
          <p className="muted">
            Connect your mailbox, then tune how emails are sent.
          </p>
        </div>
      </header>
      <div className="settings">
        <nav className="settings-nav" aria-label="Settings sections">
          {TABS.map(([k, l, Icon]) => (
            <button
              key={k}
              className={tab === k ? "on" : ""}
              aria-current={tab === k ? "page" : undefined}
              onClick={() => setTab(k)}
            >
              <Icon size={16} />
              {l}
            </button>
          ))}
        </nav>
        <div className="settings-pane">
          <div hidden={tab !== "account"}>
            <EmailAccount />
          </div>
          <div hidden={tab !== "sending"}>
            <section className="card pad">
              <h3>Sending</h3>
              <Toggle
                checked={form.paused}
                onChange={(v) => set("paused", v)}
                label="Pause all sending"
              />
              <Toggle
                checked={form.checkReplies !== false}
                onChange={(v) => set("checkReplies", v)}
                label="Look for replies in my mailbox every 10 minutes (needs IMAP)"
              />
              <div className="form-grid">
                <Field
                  label="Daily send cap"
                  hint="0 = no limit. Counts emails actually sent per day."
                >
                  <input
                    type="number"
                    min="0"
                    value={form.dailyCap}
                    onChange={(e) => set("dailyCap", e.target.value)}
                  />
                </Field>
                <Field
                  label="Time zone"
                  hint="Used for schedules and the daily cap."
                >
                  <select
                    value={form.tz}
                    onChange={(e) => set("tz", e.target.value)}
                  >
                    {ZONES.map((z) => (
                      <option key={z}>{z}</option>
                    ))}
                  </select>
                </Field>
                <Field label="Min pause between emails (sec)">
                  <input
                    type="number"
                    min="5"
                    value={form.gapMin}
                    onChange={(e) => set("gapMin", e.target.value)}
                  />
                </Field>
                <Field label="Max pause between emails (sec)">
                  <input
                    type="number"
                    min="5"
                    value={form.gapMax}
                    onChange={(e) => set("gapMax", e.target.value)}
                  />
                </Field>
                <Field
                  label="Grace after a planned time (min)"
                  hint="For 'send now' and 'specific time' schedules: how long after the planned time the app may still send. After that the email is held for your decision."
                >
                  <input
                    type="number"
                    min="5"
                    value={form.missedGraceMin ?? 60}
                    onChange={(e) => set("missedGraceMin", e.target.value)}
                  />
                </Field>
                <Field
                  label="Follow-up reminder after (days)"
                  hint="Sent emails without a reply are marked “Follow up” after this many days."
                >
                  <input
                    type="number"
                    min="1"
                    max="90"
                    value={form.followUpDays ?? 7}
                    onChange={(e) => set("followUpDays", e.target.value)}
                  />
                </Field>
              </div>
              <button className="btn primary" onClick={save}>
                Save settings
              </button>
            </section>
            <section className="card pad">
              <h3>Automatic follow-ups</h3>
              <p className="muted">
                When a professor has not answered after the follow-up reminder
                time above, the app prepares a follow-up in the same
                conversation. It stops as soon as they reply, and never contacts
                anyone marked “no follow-up”. Emails older than 60 days are left
                alone.
              </p>
              <Toggle
                checked={!!form.autoFollowUp}
                onChange={(v) => set("autoFollowUp", v)}
                label="Prepare follow-ups automatically"
              />
              {form.autoFollowUp && (
                <div className="auto-box">
                  <Field
                    label="Maximum follow-ups per person"
                    hint="Each one waits the same number of days after the previous email."
                  >
                    <select
                      value={form.autoFollowUpMax ?? 2}
                      onChange={(e) => set("autoFollowUpMax", e.target.value)}
                    >
                      {[1, 2, 3].map((n) => (
                        <option key={n} value={n}>
                          {n}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Toggle
                    checked={!!form.autoFollowUpSend}
                    onChange={(v) => set("autoFollowUpSend", v)}
                    label="Also send them automatically on weekday mornings (otherwise they wait as drafts for you to review)"
                  />
                  <Field
                    label="Signature"
                    hint="Added under every automatic follow-up. Create or edit signatures on the Signatures page."
                  >
                    <select
                      value={
                        form.autoFollowUpSignatureId ??
                        sigs.find((x) => x.isDefault)?.id ??
                        ""
                      }
                      onChange={(e) =>
                        set("autoFollowUpSignatureId", e.target.value)
                      }
                    >
                      <option value="">No signature</option>
                      {sigs.map((x) => (
                        <option key={x.id} value={x.id}>
                          {x.name}
                          {x.isDefault ? " (default)" : ""}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field
                    label="Attach to every automatic follow-up"
                    hint="Optional. Leave empty if your first email already carried your CV."
                  >
                    {docs.length ? (
                      <div className="chips">
                        {docs.map((d) => {
                          const on = (
                            form.autoFollowUpAttachments || []
                          ).includes(d.id);
                          return (
                            <label
                              key={d.id}
                              className={`chip ${on ? "on" : ""}`}
                            >
                              <input
                                type="checkbox"
                                hidden
                                checked={on}
                                onChange={() =>
                                  set(
                                    "autoFollowUpAttachments",
                                    on
                                      ? form.autoFollowUpAttachments.filter(
                                          (x) => x !== d.id,
                                        )
                                      : [
                                          ...(form.autoFollowUpAttachments ||
                                            []),
                                          d.id,
                                        ],
                                  )
                                }
                              />
                              <Paperclip size={13} /> {d.name}
                            </label>
                          );
                        })}
                      </div>
                    ) : (
                      <p className="muted small">
                        No documents yet. Add some on the Documents page.
                      </p>
                    )}
                  </Field>
                  <Field
                    label="Saved follow-up to use (follow-up #1)"
                    hint="Save templates from the Follow up window in Emails. Pick one here, or leave it on “Use the message below”. A template can bring its own signature and documents."
                  >
                    <select
                      value={form.autoFollowUpTemplateId || ""}
                      onChange={(e) =>
                        set("autoFollowUpTemplateId", e.target.value)
                      }
                    >
                      <option value="">Use the message below</option>
                      {tpls.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name}
                        </option>
                      ))}
                    </select>
                  </Field>
                  {(form.autoFollowUpMax ?? 2) > 1 &&
                    Array.from(
                      { length: Math.min(3, Number(form.autoFollowUpMax ?? 2)) - 1 },
                      (_, k) => k + 1,
                    ).map((idx) => (
                      <Field
                        key={idx}
                        label={`Follow-up #${idx + 1} uses`}
                        hint={idx === 1 ? "E.g. a shorter, last-reminder wording for the later follow-ups." : undefined}
                      >
                        <select
                          value={(form.autoFollowUpTemplateIds || [])[idx] || ""}
                          onChange={(e) => {
                            const a = [...(form.autoFollowUpTemplateIds || [])];
                            while (a.length < 3) a.push("");
                            a[idx] = e.target.value;
                            set("autoFollowUpTemplateIds", a);
                          }}
                        >
                          <option value="">Same as follow-up #1</option>
                          {tpls.map((x) => (
                            <option key={x.id} value={x.id}>
                              {x.name}
                            </option>
                          ))}
                        </select>
                      </Field>
                    ))}
                  <Field
                    label="Message"
                    hint={
                      <>
                        Placeholders: <code>{"{{name}}"}</code>{" "}
                        <code>{"{{university}}"}</code>{" "}
                        <code>{"{{subject}}"}</code> <code>{"{{email}}"}</code>{" "}
                        <code>{"{{date}}"}</code> <code>{"{{days}}"}</code>. The
                        signature chosen above is added, and your original
                        email is quoted below.
                        {form.autoFollowUpTemplateId
                          ? " A saved follow-up is selected above, so this text is not used."
                          : ""}
                      </>
                    }
                  >
                    <textarea
                      disabled={!!form.autoFollowUpTemplateId}
                      value={
                        form.autoFollowUpText ||
                        form.autoFollowUpDefaultText ||
                        ""
                      }
                      onChange={(e) => set("autoFollowUpText", e.target.value)}
                    />
                  </Field>
                </div>
              )}
              <div className="btn-row">
                <button className="btn primary" onClick={save}>
                  Save settings
                </button>
                <button
                  className="btn"
                  onClick={runNow}
                  title="Save and look for people who need a follow-up right now"
                >
                  Check now
                </button>
              </div>
            </section>
            <QuickRepliesSettings />
          </div>
          <section className="card pad" hidden={tab !== "appearance"}>
            <h3>Appearance</h3>
            <p className="muted">
              Dark is the default. The resume editor follows the same choice.
            </p>
            <ThemeSwitch labels />
          </section>
          {window.desktop && (
            <div hidden={tab !== "storage"}>
              <StoragePanel />
            </div>
          )}
          <section className="card pad about" hidden={tab !== "about"}>
            <h3>About</h3>
            <p className="muted">
              Outreach Mailer + Resume maker, a free desktop tool for sending
              outreach emails and building resumes.
            </p>
            <Credit compact />
          </section>
        </div>
      </div>
    </div>
  );
}
