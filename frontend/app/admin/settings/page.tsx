"use client";

import { AnimatePresence, motion } from "motion/react";
import {
  Eye, EyeOff, Globe, HardDrive, MapPin, Phone, Plus, RefreshCw, Save, Settings, Shield, Trash2,
} from "lucide-react";
import { useEffect, useState } from "react";
import { csrfToken } from "@/lib/auth";

// ── Types ─────────────────────────────────────────────────────────────────────

interface TicketFormSettings {
  subject_visible:      boolean;
  subject_required:     boolean;
  subject_min_len:      number;
  subject_max_len:      number;
  description_visible:  boolean;
  description_required: boolean;
  description_min_len:  number;
  description_max_len:  number;
  impact_visible:       boolean;
  impact_required:      boolean;
  updated_at:           string;
}

interface OfficeHourRow { day: string; hours: string; }
interface HolidayRow   { label: string; start: string; end: string; }

interface SiteSettings {
  support_email:         string;
  office_location:       string;
  office_phone:          string;
  office_hours:          OfficeHourRow[];
  holidays:              HolidayRow[];
  walk_in_note:          string;
  accessibility_note:    string;
  account_recovery_note: string;
  institution_name:      string;
  department_name:       string;
  helpdesk_tagline:      string;
  recovery_credentials_destination: "college" | "alternative";
  // Upload configuration
  chunk_size_mb:       number;
  upload_chunk_retries: number;
  max_upload_size_gb:  number;
  updated_at:          string;
}

interface FileScanSettings {
  magic_bytes_enabled:        boolean;
  virustotal_enabled:         boolean;
  auto_block_infected:        boolean;
  virustotal_api_key:         string;   // always masked (••••••••) in responses
  virustotal_api_key_display: string;
  alert_email:                string;
  updated_at:                 string;
}

interface AttachmentScanLogItem {
  id:           number;
  ticket_ref:   string;
  file_name:    string;
  scan_type:    "magic_bytes" | "virustotal";
  result:       "clean" | "infected" | "error" | "skipped";
  detail:       string;
  engine_count: number | null;
  scanned_at:   string;
}

// ── Defaults ──────────────────────────────────────────────────────────────────

const FORM_DEFAULTS: TicketFormSettings = {
  subject_visible: true,  subject_required: true,  subject_min_len: 5,  subject_max_len: 150,
  description_visible: true, description_required: true, description_min_len: 20, description_max_len: 5000,
  impact_visible: true, impact_required: true, updated_at: "",
};

const SITE_DEFAULTS: SiteSettings = {
  support_email:         "support@iic.edu.np",
  office_location:       "IT & NOC Department, Itahari International College, ING, Itahari, Sunsari, Nepal",
  office_phone:          "",
  office_hours:          [
    { day: "Sunday",    hours: "10:00 AM – 4:00 PM" },
    { day: "Monday",    hours: "10:00 AM – 4:00 PM" },
    { day: "Tuesday",   hours: "10:00 AM – 4:00 PM" },
    { day: "Wednesday", hours: "10:00 AM – 4:00 PM" },
    { day: "Thursday",  hours: "10:00 AM – 4:00 PM" },
    { day: "Friday",    hours: "10:00 AM – 4:00 PM" },
    { day: "Saturday",  hours: "Closed" },
  ],
  holidays:              [],
  walk_in_note:          "Walk-in support is available during office hours for urgent device issues, hardware drop-offs, and ID card replacements.",
  accessibility_note:    "",
  account_recovery_note: "If you are locked out of your IIC college account, please visit us in person with a valid college ID.",
  institution_name:      "Itahari International College",
  department_name:       "IT & NOC Department",
  helpdesk_tagline:      "Your first point of contact for IT support, account help, and self-service resources at IIC.",
  recovery_credentials_destination: "college" as const,
  chunk_size_mb:        2,
  upload_chunk_retries: 3,
  max_upload_size_gb:   25,
  updated_at:           "",
};

function messageFrom(data: unknown): string {
  if (!data || typeof data !== "object") return "An error occurred.";
  const obj = data as Record<string, unknown>;
  if (typeof obj.detail === "string") return obj.detail;
  for (const v of Object.values(obj)) {
    const flat = Array.isArray(v) ? v : [v];
    const msg = flat.find((x) => typeof x === "string");
    if (msg) return String(msg);
  }
  return "An error occurred.";
}

// ── FieldRow (ticket form) ────────────────────────────────────────────────────

function FieldRow({
  label, hint, visible, required, minLen, maxLen, showLengths,
  onVisible, onRequired, onMinLen, onMaxLen,
}: {
  label: string; hint?: string;
  visible: boolean; required: boolean;
  minLen?: number; maxLen?: number; showLengths: boolean;
  onVisible: (v: boolean) => void;
  onRequired: (v: boolean) => void;
  onMinLen?: (v: number) => void;
  onMaxLen?: (v: number) => void;
}) {
  return (
    <div style={{ background: "#fff", border: "1px solid #dbe2ee", borderRadius: 14, overflow: "hidden", opacity: visible ? 1 : 0.55 }}>
      <div style={{ display: "grid", gridTemplateColumns: "1fr auto auto", alignItems: "center", gap: 16, padding: "14px 18px" }}>
        <div>
          <strong style={{ fontSize: ".9rem", color: "#1e293b" }}>{label}</strong>
          {hint && <p style={{ margin: "2px 0 0", fontSize: ".78rem", color: "#64748b" }}>{hint}</p>}
        </div>
        <label style={{ display: "flex", alignItems: "center", gap: 7, cursor: "pointer", fontSize: ".83rem", fontWeight: 700, color: visible ? "#166534" : "#94a3b8", whiteSpace: "nowrap" }}>
          <input type="checkbox" checked={visible} onChange={(e) => onVisible(e.target.checked)} style={{ width: 15, height: 15 }} />
          {visible ? <><Eye size={13} aria-hidden="true" /> Visible</> : <><EyeOff size={13} aria-hidden="true" /> Hidden</>}
        </label>
        <label style={{ display: "flex", alignItems: "center", gap: 7, cursor: "pointer", fontSize: ".83rem", fontWeight: 700, color: required && visible ? "#1e40af" : "#94a3b8", whiteSpace: "nowrap" }}>
          <input type="checkbox" checked={required} disabled={!visible} onChange={(e) => onRequired(e.target.checked)} style={{ width: 15, height: 15 }} />
          Required
        </label>
      </div>
      {showLengths && visible && onMinLen && onMaxLen && (
        <div style={{ borderTop: "1px solid #f1f5f9", padding: "12px 18px", background: "#f8fafc", display: "flex", gap: 20, flexWrap: "wrap" }}>
          <label style={{ display: "flex", flexDirection: "column", gap: 5, fontSize: ".82rem", fontWeight: 700, color: "#374151" }}>
            Min characters
            <input type="number" min={0} max={(maxLen ?? 9999) - 1} value={minLen ?? 0}
              onChange={(e) => onMinLen(Math.max(0, Number(e.target.value)))}
              style={{ width: 90, border: "1px solid #94a3b8", borderRadius: 7, padding: "6px 9px", fontSize: ".88rem" }} />
          </label>
          <label style={{ display: "flex", flexDirection: "column", gap: 5, fontSize: ".82rem", fontWeight: 700, color: "#374151" }}>
            Max characters
            <input type="number" min={(minLen ?? 0) + 1} max={99999} value={maxLen ?? 9999}
              onChange={(e) => onMaxLen(Math.max((minLen ?? 0) + 1, Number(e.target.value)))}
              style={{ width: 110, border: "1px solid #94a3b8", borderRadius: 7, padding: "6px 9px", fontSize: ".88rem" }} />
          </label>
          <div style={{ display: "flex", alignItems: "flex-end", paddingBottom: 2 }}>
            <span style={{ fontSize: ".75rem", color: "#94a3b8" }}>Current: {minLen}–{maxLen} characters</span>
          </div>
        </div>
      )}
    </div>
  );
}

// ── Page ──────────────────────────────────────────────────────────────────────

export default function SettingsPage() {

  // ── Active tab ────────────────────────────────────────────────────────────
  const [tab, setTab] = useState<"form" | "contact" | "upload" | "scan">("form");

  // ── Ticket form state ─────────────────────────────────────────────────────
  const [formSettings,  setFormSettings]  = useState<TicketFormSettings>(FORM_DEFAULTS);
  const [formLoading,   setFormLoading]   = useState(true);
  const [formSaving,    setFormSaving]    = useState(false);

  // ── Site contact state ────────────────────────────────────────────────────
  const [siteSettings,  setSiteSettings]  = useState<SiteSettings>(SITE_DEFAULTS);
  const [siteLoading,   setSiteLoading]   = useState(true);
  const [siteSaving,    setSiteSaving]    = useState(false);

  // ── Shared feedback ───────────────────────────────────────────────────────
  const [error,  setError]  = useState("");
  const [notice, setNotice] = useState("");

  // ── File scan state ───────────────────────────────────────────────────────
  const SCAN_DEFAULTS: FileScanSettings = {
    magic_bytes_enabled: true, virustotal_enabled: false,
    auto_block_infected: true, virustotal_api_key: "",
    virustotal_api_key_display: "", alert_email: "", updated_at: "",
  };
  const [scanSettings, setScanSettings] = useState<FileScanSettings>(SCAN_DEFAULTS);
  const [scanLoading,  setScanLoading]  = useState(false);
  const [scanSaving,   setScanSaving]   = useState(false);
  const [showVtKey,    setShowVtKey]    = useState(false);
  const [newVtKey,     setNewVtKey]     = useState(""); // holds typed new key before save

  // ── Scan log state ────────────────────────────────────────────────────────
  const [scanLogs,        setScanLogs]        = useState<AttachmentScanLogItem[]>([]);
  const [scanLogsLoading, setScanLogsLoading] = useState(false);
  const [scanLogsError,   setScanLogsError]   = useState("");
  const [scanLogFilter,   setScanLogFilter]   = useState<"" | "clean" | "infected" | "error" | "skipped">("");
  const [autoRefresh,     setAutoRefresh]     = useState(false);
  const [scanLogsPage,    setScanLogsPage]    = useState(1);
  const [scanLogsCount,   setScanLogsCount]   = useState(0);
  const [scanLogsNext,    setScanLogsNext]    = useState<string | null>(null);
  const [scanLogsPrev,    setScanLogsPrev]    = useState<string | null>(null);

  // ── Load both on mount ────────────────────────────────────────────────────
  useEffect(() => {
    fetch("/api/v1/admin/settings/ticket-form/", { credentials: "include", cache: "no-store" })
      .then((r) => r.ok ? r.json() : FORM_DEFAULTS)
      .then((d) => setFormSettings({ ...FORM_DEFAULTS, ...(d as Partial<TicketFormSettings>) }))
      .catch(() => setFormSettings(FORM_DEFAULTS))
      .finally(() => setFormLoading(false));

    fetch("/api/v1/admin/settings/site/", { credentials: "include", cache: "no-store" })
      .then((r) => r.ok ? r.json() : SITE_DEFAULTS)
      .then((d) => {
        const merged = { ...SITE_DEFAULTS, ...(d as Partial<SiteSettings>) };
        if (!Array.isArray(merged.office_hours) || merged.office_hours.length === 0) {
          merged.office_hours = SITE_DEFAULTS.office_hours;
        }
        setSiteSettings(merged);
      })
      .catch(() => setSiteSettings(SITE_DEFAULTS))
      .finally(() => setSiteLoading(false));
  }, []);

  // ── Patch helpers ─────────────────────────────────────────────────────────
  function patchForm<K extends keyof TicketFormSettings>(key: K, value: TicketFormSettings[K]) {
    setFormSettings((prev) => ({ ...prev, [key]: value }));
  }
  function patchSite<K extends keyof SiteSettings>(key: K, value: SiteSettings[K]) {
    setSiteSettings((prev) => ({ ...prev, [key]: value }));
  }

  // ── Save ticket form ──────────────────────────────────────────────────────
  async function saveForm() {
    setFormSaving(true); setError(""); setNotice("");
    try {
      const token = await csrfToken();
      const body = { ...formSettings };
      delete (body as Partial<TicketFormSettings>).updated_at;
      const res = await fetch("/api/v1/admin/settings/ticket-form/", {
        method: "PATCH", credentials: "include",
        headers: { "Content-Type": "application/json", "X-CSRFToken": token },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setFormSettings({ ...FORM_DEFAULTS, ...(data as Partial<TicketFormSettings>) });
        setNotice("Ticket form settings saved.");
      } else { setError(messageFrom(data)); }
    } catch { setError("Network error."); }
    finally { setFormSaving(false); }
  }

  // ── Save site settings ────────────────────────────────────────────────────
  async function saveSite() {
    setSiteSaving(true); setError(""); setNotice("");
    try {
      const token = await csrfToken();
      const body = { ...siteSettings };
      delete (body as Partial<SiteSettings>).updated_at;
      const res = await fetch("/api/v1/admin/settings/site/", {
        method: "PATCH", credentials: "include",
        headers: { "Content-Type": "application/json", "X-CSRFToken": token },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setSiteSettings({ ...SITE_DEFAULTS, ...(data as Partial<SiteSettings>) });
        setNotice("Contact settings saved. The /contact page will reflect these changes immediately.");
      } else { setError(messageFrom(data)); }
    } catch { setError("Network error."); }
    finally { setSiteSaving(false); }
  }

  // ── Load scan settings (lazy — only when tab opened) ─────────────────────
  useEffect(() => {
    if (tab !== "scan" || scanSettings.updated_at) return;
    setScanLoading(true);
    fetch("/api/v1/admin/settings/file-scan/", { credentials: "include", cache: "no-store" })
      .then((r) => r.ok ? r.json() : SCAN_DEFAULTS)
      .then((d) => setScanSettings({ ...SCAN_DEFAULTS, ...(d as Partial<FileScanSettings>) }))
      .catch(() => {})
      .finally(() => setScanLoading(false));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab]);

  async function saveScan() {
    setScanSaving(true); setError(""); setNotice("");
    try {
      const token = await csrfToken();
      const body: Partial<FileScanSettings> & { virustotal_api_key?: string } = {
        magic_bytes_enabled: scanSettings.magic_bytes_enabled,
        virustotal_enabled:  scanSettings.virustotal_enabled,
        auto_block_infected: scanSettings.auto_block_infected,
        alert_email:         scanSettings.alert_email,
      };
      // Only send the key field if the admin typed a new one
      if (newVtKey.trim()) body.virustotal_api_key = newVtKey.trim();
      const res = await fetch("/api/v1/admin/settings/file-scan/", {
        method: "PATCH", credentials: "include",
        headers: { "Content-Type": "application/json", "X-CSRFToken": token },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setScanSettings({ ...SCAN_DEFAULTS, ...(data as Partial<FileScanSettings>) });
        setNewVtKey("");
        setNotice("File scanning settings saved.");
      } else { setError(messageFrom(data)); }
    } catch { setError("Network error."); }
    finally { setScanSaving(false); }
  }

  // ── Load scan logs ────────────────────────────────────────────────────────
  async function loadScanLogs(page = scanLogsPage) {
    setScanLogsLoading(true);
    setScanLogsError("");
    try {
      const params = new URLSearchParams();
      if (scanLogFilter) params.set("result", scanLogFilter);
      params.set("page", String(page));
      const res = await fetch(`/api/v1/admin/scan-logs/?${params}`, {
        credentials: "include", cache: "no-store",
      });
      if (!res.ok) { setScanLogsError("Failed to load scan logs."); return; }
      const data = await res.json() as { results: AttachmentScanLogItem[]; count: number; next: string | null; previous: string | null };
      setScanLogs(data.results ?? []);
      setScanLogsCount(data.count ?? 0);
      setScanLogsNext(data.next ?? null);
      setScanLogsPrev(data.previous ?? null);
    } catch {
      setScanLogsError("Network error loading scan logs.");
    } finally {
      setScanLogsLoading(false);
    }
  }

  // Load logs when the scan tab is opened, and whenever filter changes (reset to page 1)
  useEffect(() => {
    if (tab !== "scan") return;
    setScanLogsPage(1);
    loadScanLogs(1);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, scanLogFilter]);

  // Auto-refresh interval (30 s) — cleared when toggled off or when leaving the tab
  useEffect(() => {
    if (tab !== "scan" || !autoRefresh) return;
    const id = setInterval(() => loadScanLogs(scanLogsPage), 30_000);
    return () => clearInterval(id);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, autoRefresh, scanLogFilter, scanLogsPage]);

  // ── Office hours helpers ──────────────────────────────────────────────────
  function updateHourRow(i: number, key: "day" | "hours", value: string) {
    setSiteSettings((prev) => {
      const rows = [...prev.office_hours];
      rows[i] = { ...rows[i], [key]: value };
      return { ...prev, office_hours: rows };
    });
  }
  function addHourRow() {
    setSiteSettings((prev) => ({
      ...prev,
      office_hours: [...prev.office_hours, { day: "", hours: "" }],
    }));
  }
  function removeHourRow(i: number) {
    setSiteSettings((prev) => ({
      ...prev,
      office_hours: prev.office_hours.filter((_, idx) => idx !== i),
    }));
  }

  // ── Holiday helpers ───────────────────────────────────────────────────────
  function addHoliday() {
    setSiteSettings((prev) => ({
      ...prev,
      holidays: [...(prev.holidays ?? []), { label: "", start: "", end: "" }],
    }));
  }
  function updateHoliday(i: number, key: keyof HolidayRow, value: string) {
    setSiteSettings((prev) => {
      const rows = [...(prev.holidays ?? [])];
      rows[i] = { ...rows[i], [key]: value };
      return { ...prev, holidays: rows };
    });
  }
  function removeHoliday(i: number) {
    setSiteSettings((prev) => ({
      ...prev,
      holidays: (prev.holidays ?? []).filter((_, idx) => idx !== i),
    }));
  }

  const loading = tab === "form" ? formLoading : siteLoading;

  // ── Render ────────────────────────────────────────────────────────────────
  return (
    <div className="admin-content">
      <header className="admin-heading">
        <div>
          <p className="eyebrow">Configuration</p>
          <h1>Settings</h1>
          <p>Manage ticket form fields and the public contact page information.</p>
        </div>
        <Settings size={28} style={{ color: "#234395", opacity: .5 }} aria-hidden="true" />
      </header>

      {/* ── Feedback ── */}
      <AnimatePresence mode="wait">
        {notice && (
          <motion.p key="n" className="admin-notice" role="status"
            initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
            {notice}
          </motion.p>
        )}
        {error && (
          <motion.p key="e" className="admin-error" role="alert"
            initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
            {error}
          </motion.p>
        )}
      </AnimatePresence>

      {/* ── Tab bar ── */}
      <div className="svc-tab-bar" style={{ marginBottom: 24 }}>
        <button className={`svc-tab${tab === "form"    ? " active" : ""}`} onClick={() => { setTab("form");    setError(""); setNotice(""); }}>
          <Settings size={14} aria-hidden="true" /> Ticket form
        </button>
        <button className={`svc-tab${tab === "contact" ? " active" : ""}`} onClick={() => { setTab("contact"); setError(""); setNotice(""); }}>
          <Globe size={14} aria-hidden="true" /> Contact &amp; office
        </button>
        <button className={`svc-tab${tab === "upload"  ? " active" : ""}`} onClick={() => { setTab("upload");  setError(""); setNotice(""); }}>
          <HardDrive size={14} aria-hidden="true" /> File uploads
        </button>
        <button className={`svc-tab${tab === "scan" ? " active" : ""}`} onClick={() => { setTab("scan"); setError(""); setNotice(""); }}>
          <Shield size={14} aria-hidden="true" /> File scanning
        </button>
      </div>

      {loading ? (
        <div className="admin-loading">Loading settings…</div>
      ) : (
        <>
          {/* ════════════════════════════════════════════════════════════════
              TAB: TICKET FORM
          ════════════════════════════════════════════════════════════════ */}
          {tab === "form" && (
            <section aria-label="Ticket form field settings">
              <div style={{ marginBottom: 16 }}>
                <h2 style={{ margin: 0, fontSize: "1rem", color: "#1e293b" }}>Ticket submission form</h2>
                <p style={{ margin: "3px 0 0", fontSize: ".83rem", color: "#64748b" }}>
                  Toggle visibility, mark fields as required, and set character limits. Changes apply immediately.
                </p>
              </div>

              <div style={{ display: "grid", gap: 12 }}>
                <FieldRow label="Subject" hint="A short one-line summary of the issue."
                  visible={formSettings.subject_visible} required={formSettings.subject_required}
                  minLen={formSettings.subject_min_len} maxLen={formSettings.subject_max_len} showLengths
                  onVisible={(v) => patchForm("subject_visible", v)} onRequired={(v) => patchForm("subject_required", v)}
                  onMinLen={(v) => patchForm("subject_min_len", v)} onMaxLen={(v) => patchForm("subject_max_len", v)} />
                <FieldRow label="Description" hint="Detailed explanation of the issue."
                  visible={formSettings.description_visible} required={formSettings.description_required}
                  minLen={formSettings.description_min_len} maxLen={formSettings.description_max_len} showLengths
                  onVisible={(v) => patchForm("description_visible", v)} onRequired={(v) => patchForm("description_required", v)}
                  onMinLen={(v) => patchForm("description_min_len", v)} onMaxLen={(v) => patchForm("description_max_len", v)} />
                <FieldRow label="Impact" hint="Priority selector — how many people are affected."
                  visible={formSettings.impact_visible} required={formSettings.impact_required} showLengths={false}
                  onVisible={(v) => patchForm("impact_visible", v)} onRequired={(v) => patchForm("impact_required", v)} />
              </div>

              {/* Preview */}
              <div style={{ marginTop: 16, background: "#f8fafc", border: "1px solid #e2e8f0", borderRadius: 12, padding: "14px 18px" }}>
                <p style={{ margin: "0 0 8px", fontWeight: 700, fontSize: ".83rem", color: "#475569" }}>Form preview</p>
                <div style={{ display: "flex", gap: 10, flexWrap: "wrap", fontSize: ".78rem" }}>
                  {[
                    { key: "subject",     label: "Subject",     vis: formSettings.subject_visible,     req: formSettings.subject_required },
                    { key: "description", label: "Description", vis: formSettings.description_visible, req: formSettings.description_required },
                    { key: "impact",      label: "Impact",      vis: formSettings.impact_visible,      req: formSettings.impact_required },
                  ].map(({ key, label, vis, req }) => (
                    <span key={key} style={{
                      display: "inline-flex", alignItems: "center", gap: 5,
                      padding: "3px 10px", borderRadius: 999, fontWeight: 700,
                      background: vis ? (req ? "#dbeafe" : "#f0fdf4") : "#f1f5f9",
                      color: vis ? (req ? "#1e40af" : "#166534") : "#94a3b8",
                    }}>
                      {vis ? (req ? "✱" : "○") : "—"} {label}
                    </span>
                  ))}
                  <span style={{ color: "#94a3b8", alignSelf: "center" }}>✱ required &nbsp;○ optional &nbsp;— hidden</span>
                </div>
              </div>

              <div style={{ marginTop: 24, display: "flex", justifyContent: "flex-end" }}>
                <button className="primary-button" onClick={saveForm} disabled={formSaving}
                  style={{ display: "flex", alignItems: "center", gap: 8, padding: "11px 22px" }}>
                  {formSaving ? "Saving…" : <><Save size={16} aria-hidden="true" /> Save form settings</>}
                </button>
              </div>
            </section>
          )}

          {/* ════════════════════════════════════════════════════════════════
              TAB: CONTACT & OFFICE
          ════════════════════════════════════════════════════════════════ */}
          {tab === "contact" && (
            <section aria-label="Contact and office settings" style={{ display: "flex", flexDirection: "column", gap: 28 }}>

              {/* ── Contact info ── */}
              <div style={{ background: "#fff", border: "1px solid #dbe2ee", borderRadius: 14, padding: "20px 22px" }}>
                <h2 style={{ margin: "0 0 16px", fontSize: ".95rem", fontWeight: 800, display: "flex", alignItems: "center", gap: 8 }}>
                  <MapPin size={16} style={{ color: "#234395" }} aria-hidden="true" /> Contact information
                </h2>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14 }}>
                  <label style={{ display: "flex", flexDirection: "column", gap: 5, fontSize: ".83rem", fontWeight: 700, color: "#374151" }}>
                    Support email <span style={{ fontWeight: 400, color: "#64748b" }}>(shown on contact page)</span>
                    <input type="email" value={siteSettings.support_email}
                      onChange={(e) => patchSite("support_email", e.target.value)}
                      style={{ border: "1px solid #94a3b8", borderRadius: 8, padding: "8px 11px", fontSize: ".88rem" }} />
                  </label>
                  <label style={{ display: "flex", flexDirection: "column", gap: 5, fontSize: ".83rem", fontWeight: 700, color: "#374151" }}>
                    Office phone <span style={{ fontWeight: 400, color: "#64748b" }}>(optional)</span>
                    <input type="tel" value={siteSettings.office_phone}
                      onChange={(e) => patchSite("office_phone", e.target.value)}
                      placeholder="e.g. +977-25-123456"
                      style={{ border: "1px solid #94a3b8", borderRadius: 8, padding: "8px 11px", fontSize: ".88rem" }} />
                  </label>
                  <label style={{ display: "flex", flexDirection: "column", gap: 5, fontSize: ".83rem", fontWeight: 700, color: "#374151", gridColumn: "1 / -1" }}>
                    Office location / address
                    <input type="text" value={siteSettings.office_location}
                      onChange={(e) => patchSite("office_location", e.target.value)}
                      placeholder="IT & NOC Department, IIC, Itahari, Sunsari, Nepal"
                      style={{ border: "1px solid #94a3b8", borderRadius: 8, padding: "8px 11px", fontSize: ".88rem" }} />
                    <span style={{ fontSize: ".73rem", color: "#94a3b8" }}>
                      Separate with commas — each comma-separated segment becomes its own line on the contact page.
                    </span>
                  </label>
                </div>
              </div>

              {/* ── Institution branding ── */}
              <div style={{ background: "#fff", border: "1px solid #dbe2ee", borderRadius: 14, padding: "20px 22px" }}>
                <h2 style={{ margin: "0 0 16px", fontSize: ".95rem", fontWeight: 800, display: "flex", alignItems: "center", gap: 8 }}>
                  <Globe size={16} style={{ color: "#234395" }} aria-hidden="true" /> Institution &amp; footer text
                </h2>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14 }}>
                  {([
                    { key: "institution_name" as const, label: "Institution name", ph: "Itahari International College" },
                    { key: "department_name"  as const, label: "Department name",  ph: "IT & NOC Department" },
                  ]).map(({ key, label, ph }) => (
                    <label key={key} style={{ display: "flex", flexDirection: "column", gap: 5, fontSize: ".83rem", fontWeight: 700, color: "#374151" }}>
                      {label}
                      <input type="text" value={siteSettings[key]}
                        onChange={(e) => patchSite(key, e.target.value)}
                        placeholder={ph}
                        style={{ border: "1px solid #94a3b8", borderRadius: 8, padding: "8px 11px", fontSize: ".88rem" }} />
                    </label>
                  ))}
                  <label style={{ display: "flex", flexDirection: "column", gap: 5, fontSize: ".83rem", fontWeight: 700, color: "#374151", gridColumn: "1 / -1" }}>
                    Helpdesk tagline <span style={{ fontWeight: 400, color: "#64748b" }}>(shown in site footer)</span>
                    <input type="text" value={siteSettings.helpdesk_tagline}
                      onChange={(e) => patchSite("helpdesk_tagline", e.target.value)}
                      maxLength={200}
                      style={{ border: "1px solid #94a3b8", borderRadius: 8, padding: "8px 11px", fontSize: ".88rem" }} />
                  </label>
                </div>
              </div>

              {/* ── Office hours ── */}
              <div style={{ background: "#fff", border: "1px solid #dbe2ee", borderRadius: 14, padding: "20px 22px" }}>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 16 }}>
                  <h2 style={{ margin: 0, fontSize: ".95rem", fontWeight: 800, display: "flex", alignItems: "center", gap: 8 }}>
                    <Phone size={16} style={{ color: "#234395" }} aria-hidden="true" /> Office hours
                  </h2>
                  <button type="button" onClick={addHourRow}
                    style={{ display: "flex", alignItems: "center", gap: 6, border: "1px solid #dbe2ee", borderRadius: 8, padding: "6px 12px", background: "#f8fafc", cursor: "pointer", fontSize: ".82rem", fontWeight: 700 }}>
                    <Plus size={13} aria-hidden="true" /> Add row
                  </button>
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  {siteSettings.office_hours.map((row, i) => (
                    <div key={i} style={{ display: "grid", gridTemplateColumns: "1fr 1fr auto", gap: 10, alignItems: "center" }}>
                      <input type="text" value={row.day} placeholder="e.g. Monday"
                        onChange={(e) => updateHourRow(i, "day", e.target.value)}
                        style={{ border: "1px solid #94a3b8", borderRadius: 8, padding: "7px 11px", fontSize: ".88rem" }} />
                      <input type="text" value={row.hours} placeholder='e.g. 10:00 AM – 4:00 PM or "Closed"'
                        onChange={(e) => updateHourRow(i, "hours", e.target.value)}
                        style={{ border: "1px solid #94a3b8", borderRadius: 8, padding: "7px 11px", fontSize: ".88rem" }} />
                      <button type="button" onClick={() => removeHourRow(i)} aria-label={`Remove ${row.day}`}
                        style={{ width: 32, height: 32, border: "1px solid #fecaca", borderRadius: 7, background: "#fff", cursor: "pointer", color: "#dc2626", display: "grid", placeItems: "center" }}>
                        <Trash2 size={14} aria-hidden="true" />
                      </button>
                    </div>
                  ))}
                </div>
                <p style={{ margin: "10px 0 0", fontSize: ".75rem", color: "#94a3b8" }}>
                  Use &ldquo;Closed&rdquo; for the hours column on closed days. Leave empty to use the frontend defaults.
                </p>
              </div>

              {/* ── Holidays & closures ── */}
              <div style={{ background: "#fff", border: "1px solid #dbe2ee", borderRadius: 14, padding: "20px 22px" }}>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 16 }}>
                  <div>
                    <h2 style={{ margin: "0 0 3px", fontSize: ".95rem", fontWeight: 800, display: "flex", alignItems: "center", gap: 8 }}>
                      🏖️ Holidays &amp; closures
                    </h2>
                    <p style={{ margin: 0, fontSize: ".78rem", color: "#64748b" }}>
                      SLA alerts are paused and users see a notice during these periods.
                    </p>
                  </div>
                  <button type="button" onClick={addHoliday}
                    style={{ display: "flex", alignItems: "center", gap: 6, border: "1px solid #dbe2ee", borderRadius: 8, padding: "6px 12px", background: "#f8fafc", cursor: "pointer", fontSize: ".82rem", fontWeight: 700 }}>
                    <Plus size={13} aria-hidden="true" /> Add closure
                  </button>
                </div>

                {(siteSettings.holidays ?? []).length === 0 ? (
                  <p style={{ fontSize: ".82rem", color: "#94a3b8", fontStyle: "italic", margin: 0 }}>
                    No holidays configured. Add one above to pause SLA alerts during college closures.
                  </p>
                ) : (
                  <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                    {(siteSettings.holidays ?? []).map((row, i) => {
                      const today = new Date().toISOString().slice(0, 10);
                      const isActive = row.start && row.end && row.start <= today && today <= row.end;
                      const isPast   = row.end && row.end < today;
                      return (
                        <div key={i} style={{
                          display: "grid", gridTemplateColumns: "1fr auto auto auto",
                          gap: 10, alignItems: "center",
                          padding: "10px 12px", borderRadius: 10,
                          background: isActive ? "#fef9c3" : isPast ? "#f8fafc" : "#fff",
                          border: `1px solid ${isActive ? "#fcd34d" : "#e2e8f0"}`,
                        }}>
                          <input
                            type="text"
                            value={row.label}
                            placeholder="e.g. Dashain Break"
                            onChange={(e) => updateHoliday(i, "label", e.target.value)}
                            style={{ border: "1px solid #94a3b8", borderRadius: 8, padding: "7px 11px", fontSize: ".88rem" }}
                          />
                          <input
                            type="date"
                            value={row.start}
                            onChange={(e) => updateHoliday(i, "start", e.target.value)}
                            style={{ border: "1px solid #94a3b8", borderRadius: 8, padding: "7px 9px", fontSize: ".85rem" }}
                            aria-label="Start date"
                          />
                          <input
                            type="date"
                            value={row.end}
                            onChange={(e) => updateHoliday(i, "end", e.target.value)}
                            style={{ border: "1px solid #94a3b8", borderRadius: 8, padding: "7px 9px", fontSize: ".85rem" }}
                            aria-label="End date"
                          />
                          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                            {isActive && (
                              <span style={{ fontSize: ".7rem", fontWeight: 800, background: "#fef08a", color: "#854d0e", padding: "2px 7px", borderRadius: 999 }}>
                                Active
                              </span>
                            )}
                            {isPast && (
                              <span style={{ fontSize: ".7rem", fontWeight: 700, background: "#f1f5f9", color: "#94a3b8", padding: "2px 7px", borderRadius: 999 }}>
                                Past
                              </span>
                            )}
                            <button
                              type="button"
                              onClick={() => removeHoliday(i)}
                              aria-label={`Remove ${row.label || "holiday"}`}
                              style={{ width: 30, height: 30, border: "1px solid #fecaca", borderRadius: 7, background: "#fff", cursor: "pointer", color: "#dc2626", display: "grid", placeItems: "center" }}
                            >
                              <Trash2 size={13} aria-hidden="true" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* ── Contact page notes ── */}
              <div style={{ background: "#fff", border: "1px solid #dbe2ee", borderRadius: 14, padding: "20px 22px" }}>
                <h2 style={{ margin: "0 0 16px", fontSize: ".95rem", fontWeight: 800 }}>
                  Contact page notes
                </h2>
                <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
                  {([
                    { key: "account_recovery_note" as const, label: "Account recovery note", hint: "Shown in the blue info card on the contact page." },
                    { key: "walk_in_note"          as const, label: "Walk-in support note",   hint: "Shown in the yellow info card on the contact page." },
                    { key: "accessibility_note"    as const, label: "Accessibility note",      hint: "Leave blank to use the auto-generated email link fallback." },
                  ]).map(({ key, label, hint }) => (
                    <label key={key} style={{ display: "flex", flexDirection: "column", gap: 5, fontSize: ".83rem", fontWeight: 700, color: "#374151" }}>
                      {label} <span style={{ fontWeight: 400, color: "#64748b" }}>{hint}</span>
                      <textarea rows={3} value={siteSettings[key]}
                        onChange={(e) => patchSite(key, e.target.value)}
                        style={{ border: "1px solid #94a3b8", borderRadius: 8, padding: "8px 11px", fontSize: ".85rem", fontFamily: "inherit", resize: "vertical" }} />
                    </label>
                  ))}
                </div>
              </div>

              {/* ── Account recovery email destination ── */}
              <div style={{ background: "#fff", border: "1px solid #dbe2ee", borderRadius: 14, padding: "20px 22px" }}>
                <h2 style={{ margin: "0 0 6px", fontSize: ".95rem", fontWeight: 800 }}>
                  Account recovery — credentials destination
                </h2>
                <p style={{ margin: "0 0 16px", fontSize: ".83rem", color: "#64748b", lineHeight: 1.55 }}>
                  Choose where to send the backup code and temporary password when an admin
                  dispatches credentials for a college account recovery ticket.
                </p>

                <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                  {(
                    [
                      {
                        value: "college" as const,
                        label: "College email address",
                        desc:  "Send to the requester\u2019s @iic.edu.np account (the locked account). Requires the student to have another way to access it, or for staff to hand credentials over in person.",
                        border: "#bfdbfe", bg: "#eff6ff", color: "#1e40af",
                      },
                      {
                        value: "alternative" as const,
                        label: "Alternative contact email",
                        desc:  "Send to the personal / backup email the student provided on the account recovery form. Recommended when the college account is inaccessible.",
                        border: "#bbf7d0", bg: "#f0fdf4", color: "#15803d",
                      },
                    ] as const
                  ).map((opt) => {
                    const selected = siteSettings.recovery_credentials_destination === opt.value;
                    return (
                      <label
                        key={opt.value}
                        style={{
                          display: "flex", alignItems: "flex-start", gap: 12, cursor: "pointer",
                          border: `1.5px solid ${selected ? opt.border : "#e2e8f0"}`,
                          borderRadius: 10, padding: "13px 15px",
                          background: selected ? opt.bg : "#fff",
                          transition: "border-color 120ms, background 120ms",
                        }}
                      >
                        <input
                          type="radio"
                          name="recovery_destination"
                          value={opt.value}
                          checked={selected}
                          onChange={() => patchSite("recovery_credentials_destination", opt.value)}
                          style={{ marginTop: 3, flexShrink: 0, accentColor: opt.color }}
                        />
                        <div>
                          <p style={{ margin: "0 0 3px", fontWeight: 750, fontSize: ".88rem",
                            color: selected ? opt.color : "#374151" }}>
                            {opt.label}
                          </p>
                          <p style={{ margin: 0, fontSize: ".78rem", color: "#64748b", lineHeight: 1.55 }}>
                            {opt.desc}
                          </p>
                        </div>
                      </label>
                    );
                  })}
                </div>

                <p style={{ margin: "10px 0 0", fontSize: ".75rem", color: "#94a3b8", lineHeight: 1.55 }}>
                  If &ldquo;Alternative contact&rdquo; is selected but the requester did not fill
                  in that field, the system falls back to the college email automatically.
                </p>
              </div>

              <div style={{ display: "flex", justifyContent: "flex-end" }}>
                <button className="primary-button" onClick={saveSite} disabled={siteSaving}
                  style={{ display: "flex", alignItems: "center", gap: 8, padding: "11px 22px" }}>
                  {siteSaving ? "Saving…" : <><Save size={16} aria-hidden="true" /> Save contact settings</>}
                </button>
              </div>
          </section>
          )}

          {/* ════════════════════════════════════════════════════════════════
              TAB: FILE UPLOADS
          ════════════════════════════════════════════════════════════════ */}
          {tab === "upload" && (
            <section aria-label="File upload configuration" style={{ display: "flex", flexDirection: "column", gap: 24 }}>

              <div style={{ background: "#fff", border: "1px solid #dbe2ee", borderRadius: 14, padding: "20px 22px" }}>
                <h2 style={{ margin: "0 0 4px", fontSize: ".95rem", fontWeight: 800, display: "flex", alignItems: "center", gap: 8 }}>
                  <HardDrive size={16} style={{ color: "#234395" }} aria-hidden="true" /> Chunked upload settings
                </h2>
                <p style={{ margin: "0 0 20px", fontSize: ".82rem", color: "#64748b", lineHeight: 1.6 }}>
                  These values are read by the admin software upload page. Adjusting them lets you
                  balance reliability (smaller chunks, more retries) against efficiency (larger chunks,
                  fewer round trips).<br />
                  <strong>Cloudflare Tunnel:</strong> keep chunk size ≤ 10 MB to avoid proxy timeouts.{" "}
                  <strong>Direct / private server:</strong> you can safely raise it to 50–90 MB.
                </p>

                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 20 }}>

                  {/* Chunk size */}
                  <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                    <label htmlFor="upload-chunk-size" style={{ fontSize: ".83rem", fontWeight: 700, color: "#374151" }}>
                      Chunk size (MB)
                    </label>
                    <input
                      id="upload-chunk-size"
                      type="number" min={1} max={50} step={1}
                      value={siteSettings.chunk_size_mb}
                      onChange={(e) => patchSite("chunk_size_mb", Math.min(50, Math.max(1, Number(e.target.value))))}
                      style={{ border: "1px solid #94a3b8", borderRadius: 8, padding: "9px 12px", fontSize: ".9rem", width: "100%" }}
                    />
                    <p style={{ margin: 0, fontSize: ".74rem", color: "#94a3b8", lineHeight: 1.5 }}>
                      1–50 MB per chunk. Each chunk is a separate HTTP request.
                      Keep ≤ 5 MB behind Cloudflare Tunnel to avoid proxy timeouts.
                    </p>
                    {/* Visual recommendation bands */}
                    <div style={{ display: "flex", gap: 4, marginTop: 2 }}>
                      {[
                        { label: "Cloudflare", max: 5,  color: "#fef3c7", text: "#92400e", border: "#fcd34d" },
                        { label: "Balanced",   max: 20, color: "#f0fdf4", text: "#166534", border: "#86efac" },
                        { label: "Direct",     max: 95, color: "#eef2ff", text: "#3730a3", border: "#a5b4fc" },
                      ].map((band) => {
                        const active = siteSettings.chunk_size_mb <= band.max;
                        return (
                          <span key={band.label} style={{
                            flex: 1, textAlign: "center", fontSize: ".68rem", fontWeight: 700,
                            padding: "3px 0", borderRadius: 6,
                            background: active ? band.color : "#f8fafc",
                            color:      active ? band.text  : "#cbd5e1",
                            border:     `1px solid ${active ? band.border : "#e2e8f0"}`,
                          }}>
                            {band.label}
                          </span>
                        );
                      })}
                    </div>
                  </div>

                  {/* Retries */}
                  <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                    <label htmlFor="upload-retries" style={{ fontSize: ".83rem", fontWeight: 700, color: "#374151" }}>
                      Chunk retries
                    </label>
                    <input
                      id="upload-retries"
                      type="number" min={0} max={10} step={1}
                      value={siteSettings.upload_chunk_retries}
                      onChange={(e) => patchSite("upload_chunk_retries", Math.min(10, Math.max(0, Number(e.target.value))))}
                      style={{ border: "1px solid #94a3b8", borderRadius: 8, padding: "9px 12px", fontSize: ".9rem", width: "100%" }}
                    />
                    <p style={{ margin: 0, fontSize: ".74rem", color: "#94a3b8", lineHeight: 1.5 }}>
                      0–10. How many times to retry a failed chunk before giving up.
                      Each retry waits 2×, 4×, 8× seconds (exponential back-off).
                    </p>
                  </div>

                  {/* Max file size */}
                  <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                    <label htmlFor="upload-max-size" style={{ fontSize: ".83rem", fontWeight: 700, color: "#374151" }}>
                      Max file size (GB)
                    </label>
                    <input
                      id="upload-max-size"
                      type="number" min={1} max={100} step={1}
                      value={siteSettings.max_upload_size_gb}
                      onChange={(e) => patchSite("max_upload_size_gb", Math.min(100, Math.max(1, Number(e.target.value))))}
                      style={{ border: "1px solid #94a3b8", borderRadius: 8, padding: "9px 12px", fontSize: ".9rem", width: "100%" }}
                    />
                    <p style={{ margin: 0, fontSize: ".74rem", color: "#94a3b8", lineHeight: 1.5 }}>
                      1–100 GB. Validated both in the browser and on the server when the upload session is initialised.
                    </p>
                  </div>

                </div>
              </div>

              {/* Summary card */}
              <div style={{ background: "#f8fafc", border: "1px solid #e2e8f0", borderRadius: 12, padding: "14px 18px" }}>
                <p style={{ margin: "0 0 8px", fontWeight: 700, fontSize: ".83rem", color: "#475569" }}>
                  Current effective behaviour
                </p>
                <div style={{ display: "flex", gap: 12, flexWrap: "wrap", fontSize: ".8rem" }}>
                  {[
                    {
                      label: "Chunks for a 1 GB file",
                      value: `${Math.ceil(1024 / siteSettings.chunk_size_mb)} chunks × ${siteSettings.chunk_size_mb} MB`,
                    },
                    {
                      label: "Chunks for a 10 GB file",
                      value: `${Math.ceil(10240 / siteSettings.chunk_size_mb)} chunks × ${siteSettings.chunk_size_mb} MB`,
                    },
                    {
                      label: "Max retries per chunk",
                      value: `${siteSettings.upload_chunk_retries} (${siteSettings.upload_chunk_retries === 0 ? "no retries" : "up to " + (Math.pow(2, siteSettings.upload_chunk_retries + 1) - 2) + "s back-off"})`,
                    },
                    {
                      label: "Max upload size",
                      value: `${siteSettings.max_upload_size_gb} GB`,
                    },
                  ].map(({ label, value }) => (
                    <div key={label} style={{ background: "#fff", border: "1px solid #e2e8f0", borderRadius: 8, padding: "8px 14px", minWidth: 180 }}>
                      <p style={{ margin: "0 0 2px", fontSize: ".72rem", color: "#94a3b8", fontWeight: 600 }}>{label}</p>
                      <strong style={{ color: "#234395", fontSize: ".85rem" }}>{value}</strong>
                    </div>
                  ))}
                </div>
              </div>

              <div style={{ display: "flex", justifyContent: "flex-end" }}>
                <button className="primary-button" onClick={saveSite} disabled={siteSaving}
                  style={{ display: "flex", alignItems: "center", gap: 8, padding: "11px 22px" }}>
                  {siteSaving ? "Saving…" : <><Save size={16} aria-hidden="true" /> Save upload settings</>}
                </button>
              </div>
            </section>
          )}

          {/* ── File scanning tab ── */}
          {tab === "scan" && (
            <section>
              <h2 style={{ margin: "0 0 6px", fontSize: "1rem", fontWeight: 800 }}>File attachment scanning</h2>
              <p style={{ margin: "0 0 24px", color: "var(--muted)", fontSize: ".88rem", lineHeight: 1.6 }}>
                Files uploaded with tickets are scanned before staff can download them.
                Magic-bytes checks run locally; VirusTotal uses an external API.
              </p>

              {scanLoading ? (
                <div className="admin-loading">Loading scan settings…</div>
              ) : (
                <div style={{ display: "grid", gap: 20 }}>

                  {/* Magic-bytes toggle */}
                  <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 12, padding: "18px 20px" }}>
                    <label style={{ display: "flex", alignItems: "flex-start", gap: 12, cursor: "pointer" }}>
                      <input type="checkbox" checked={scanSettings.magic_bytes_enabled}
                        onChange={(e) => setScanSettings((p) => ({ ...p, magic_bytes_enabled: e.target.checked }))}
                        style={{ width: 16, height: 16, marginTop: 2, flexShrink: 0 }} />
                      <div>
                        <p style={{ margin: "0 0 4px", fontWeight: 700, fontSize: ".92rem" }}>
                          Enable magic-bytes check
                        </p>
                        <p style={{ margin: 0, color: "var(--muted)", fontSize: ".83rem", lineHeight: 1.55 }}>
                          Reads the first bytes of each uploaded file and verifies the signature matches
                          the claimed type. Catches files disguised as PDFs or images (e.g. renamed PHP scripts).
                          Runs locally — no external service needed. Recommended to keep on.
                        </p>
                      </div>
                    </label>
                  </div>

                  {/* VirusTotal toggle + key */}
                  <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 12, padding: "18px 20px", display: "grid", gap: 14 }}>
                    <label style={{ display: "flex", alignItems: "flex-start", gap: 12, cursor: "pointer" }}>
                      <input type="checkbox" checked={scanSettings.virustotal_enabled}
                        onChange={(e) => setScanSettings((p) => ({ ...p, virustotal_enabled: e.target.checked }))}
                        style={{ width: 16, height: 16, marginTop: 2, flexShrink: 0 }} />
                      <div>
                        <p style={{ margin: "0 0 4px", fontWeight: 700, fontSize: ".92rem" }}>
                          Enable VirusTotal scanning
                        </p>
                        <p style={{ margin: 0, color: "var(--muted)", fontSize: ".83rem", lineHeight: 1.55 }}>
                          Uploads each file to VirusTotal for scanning by 70+ antivirus engines.
                          Requires an API key (free tier: 500 requests/day). Files are shared with VirusTotal's
                          database — do not enable for sensitive uploads such as ID documents.
                          Scanning runs in the background; students are not delayed.
                        </p>
                      </div>
                    </label>

                    {/* API key field */}
                    <div style={{ paddingLeft: 28 }}>
                      <label style={{ display: "grid", gap: 6, fontSize: ".82rem", fontWeight: 700, color: "#374151" }}>
                        VirusTotal API key
                        <div style={{ display: "flex", gap: 8 }}>
                          <input
                            type={showVtKey ? "text" : "password"}
                            value={newVtKey || (scanSettings.virustotal_api_key_display ? "••••••••" : "")}
                            onChange={(e) => setNewVtKey(e.target.value)}
                            onFocus={() => { if (!newVtKey) setNewVtKey(""); }}
                            placeholder="Paste new API key to update"
                            style={{ flex: 1, border: "1px solid #d1d5db", borderRadius: 7, padding: "8px 10px", fontSize: ".88rem", fontFamily: newVtKey ? "ui-monospace,monospace" : "inherit" }}
                          />
                          <button type="button" onClick={() => setShowVtKey((v) => !v)}
                            style={{ border: "1px solid #d1d5db", borderRadius: 7, padding: "0 12px", background: "#f8fafc", cursor: "pointer" }}
                            aria-label={showVtKey ? "Hide key" : "Show key"}>
                            {showVtKey ? <EyeOff size={15} aria-hidden="true" /> : <Eye size={15} aria-hidden="true" />}
                          </button>
                        </div>
                        <small style={{ color: "#94a3b8", fontWeight: 400 }}>
                          {scanSettings.virustotal_api_key_display
                            ? "Key is set — paste a new value to rotate it."
                            : "No key set — falls back to VIRUSTOTAL_API_KEY env var if present."}
                        </small>
                      </label>
                    </div>
                  </div>

                  {/* Auto-block + alert email */}
                  <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 12, padding: "18px 20px", display: "grid", gap: 14 }}>
                    <label style={{ display: "flex", alignItems: "flex-start", gap: 12, cursor: "pointer" }}>
                      <input type="checkbox" checked={scanSettings.auto_block_infected}
                        onChange={(e) => setScanSettings((p) => ({ ...p, auto_block_infected: e.target.checked }))}
                        style={{ width: 16, height: 16, marginTop: 2, flexShrink: 0 }} />
                      <div>
                        <p style={{ margin: "0 0 4px", fontWeight: 700, fontSize: ".92rem" }}>
                          Auto-block infected files
                        </p>
                        <p style={{ margin: 0, color: "var(--muted)", fontSize: ".83rem", lineHeight: 1.55 }}>
                          When on, files flagged as infected are blocked from download.
                          When off, staff are alerted but the file stays accessible — useful for investigating false positives.
                        </p>
                      </div>
                    </label>

                    <label style={{ display: "grid", gap: 6, fontSize: ".82rem", fontWeight: 700, color: "#374151" }}>
                      Scan alert email
                      <input
                        type="email"
                        value={scanSettings.alert_email}
                        onChange={(e) => setScanSettings((p) => ({ ...p, alert_email: e.target.value }))}
                        placeholder="Leave blank to use support email from Site settings"
                        style={{ border: "1px solid #d1d5db", borderRadius: 7, padding: "8px 10px", fontSize: ".88rem" }}
                      />
                      <small style={{ color: "#94a3b8", fontWeight: 400 }}>
                        Email address to notify when an infected file is detected.
                      </small>
                    </label>
                  </div>

                  <div style={{ display: "flex", justifyContent: "flex-end" }}>
                    <button className="primary-button" onClick={saveScan} disabled={scanSaving}
                      style={{ display: "flex", alignItems: "center", gap: 8, padding: "11px 22px" }}>
                      {scanSaving ? "Saving…" : <><Save size={16} aria-hidden="true" /> Save scan settings</>}
                    </button>
                  </div>
                </div>
              )}

              {/* ── Scan log table ─────────────────────────────────────────── */}
              <div style={{ marginTop: 36 }}>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 12, marginBottom: 14 }}>
                  <div>
                    <h3 style={{ margin: 0, fontSize: ".95rem", fontWeight: 800, color: "#1e293b" }}>
                      Scan log
                    </h3>
                    <p style={{ margin: "2px 0 0", fontSize: ".78rem", color: "#64748b" }}>
                      Audit trail of every magic-bytes and VirusTotal scan decision.
                    </p>
                  </div>

                  {/* Controls */}
                  <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                    {/* Filter pills */}
                    <div style={{ display: "flex", gap: 6 }}>
                      {(["", "clean", "infected", "error", "skipped"] as const).map((f) => {
                        const labels: Record<string, string> = { "": "All", clean: "Clean", infected: "Infected", error: "Error", skipped: "Skipped" };
                        const active = scanLogFilter === f;
                        return (
                          <button key={f} onClick={() => setScanLogFilter(f)}
                            style={{
                              padding: "5px 12px", borderRadius: 999, fontSize: ".78rem", fontWeight: 700,
                              cursor: "pointer", border: `1.5px solid ${active ? "#234395" : "#dbe2ee"}`,
                              background: active ? "#234395" : "#f8fafc",
                              color:      active ? "#fff"    : "#64748b",
                              transition: "all 120ms",
                            }}>
                            {labels[f]}
                          </button>
                        );
                      })}
                    </div>

                    {/* Auto-refresh toggle */}
                    <label style={{ display: "flex", alignItems: "center", gap: 7, fontSize: ".82rem", fontWeight: 700, color: autoRefresh ? "#166534" : "#64748b", cursor: "pointer", userSelect: "none" }}>
                      <input
                        type="checkbox"
                        checked={autoRefresh}
                        onChange={(e) => setAutoRefresh(e.target.checked)}
                        style={{ width: 15, height: 15 }}
                      />
                      Auto-refresh (30 s)
                    </label>

                    {/* Manual refresh */}
                    <button
                      onClick={() => loadScanLogs(scanLogsPage)}
                      disabled={scanLogsLoading}
                      style={{ display: "flex", alignItems: "center", gap: 6, border: "1px solid #dbe2ee", borderRadius: 8, padding: "6px 13px", background: "#f8fafc", cursor: "pointer", fontSize: ".82rem", fontWeight: 700, color: "#374151" }}
                      aria-label="Refresh scan logs"
                    >
                      <RefreshCw size={13} style={{ animation: scanLogsLoading ? "spin 1s linear infinite" : "none" }} aria-hidden="true" />
                      {scanLogsLoading ? "Loading…" : "Refresh"}
                    </button>
                  </div>
                </div>

                {scanLogsError && (
                  <p style={{ margin: "0 0 12px", color: "#dc2626", fontSize: ".83rem" }}>{scanLogsError}</p>
                )}

                {scanLogs.length === 0 && !scanLogsLoading ? (
                  <div style={{ textAlign: "center", padding: "40px 0", color: "#94a3b8", fontSize: ".88rem", border: "1px solid #e2e8f0", borderRadius: 12, background: "#fafafa" }}>
                    {scanLogFilter ? `No ${scanLogFilter} scan results found.` : "No scan log entries yet. Upload a file to trigger a scan."}
                  </div>
                ) : (
                  <>
                  <div style={{ overflowX: "auto", borderRadius: 12, border: "1px solid #e2e8f0" }}>
                    <table style={{ width: "100%", borderCollapse: "collapse", fontSize: ".83rem" }}>
                      <thead>
                        <tr style={{ background: "#f8fafc", borderBottom: "1px solid #e2e8f0" }}>
                          {["Time", "File", "Ticket", "Scan type", "Result", "Detail", "Engines"].map((h) => (
                            <th key={h} style={{ padding: "10px 14px", textAlign: "left", fontWeight: 700, color: "#475569", whiteSpace: "nowrap" }}>{h}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {scanLogs.map((log, i) => {
                          const resultConfig: Record<string, { bg: string; color: string; label: string }> = {
                            clean:    { bg: "#dcfce7", color: "#166534", label: "Clean"    },
                            infected: { bg: "#fee2e2", color: "#991b1b", label: "Infected" },
                            error:    { bg: "#fef3c7", color: "#92400e", label: "Error"    },
                            skipped:  { bg: "#f1f5f9", color: "#64748b", label: "Skipped"  },
                          };
                          const rc = resultConfig[log.result] ?? resultConfig.error;
                          const ts = new Date(log.scanned_at);
                          const timeStr = ts.toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
                          return (
                            <tr key={log.id} style={{ borderBottom: i < scanLogs.length - 1 ? "1px solid #f1f5f9" : "none", background: i % 2 === 0 ? "#fff" : "#fafcff" }}>
                              <td style={{ padding: "9px 14px", whiteSpace: "nowrap", color: "#64748b" }}>{timeStr}</td>
                              <td style={{ padding: "9px 14px", maxWidth: 200, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={log.file_name}>
                                {log.file_name || <span style={{ color: "#94a3b8" }}>—</span>}
                              </td>
                              <td style={{ padding: "9px 14px", whiteSpace: "nowrap", color: "#234395", fontWeight: 700 }}>
                                {log.ticket_ref || <span style={{ color: "#94a3b8", fontWeight: 400 }}>—</span>}
                              </td>
                              <td style={{ padding: "9px 14px", whiteSpace: "nowrap" }}>
                                <span style={{ padding: "2px 8px", borderRadius: 999, fontSize: ".75rem", fontWeight: 700,
                                  background: log.scan_type === "virustotal" ? "#eef2ff" : "#f0fdf4",
                                  color:      log.scan_type === "virustotal" ? "#3730a3" : "#15803d" }}>
                                  {log.scan_type === "virustotal" ? "VirusTotal" : "Magic bytes"}
                                </span>
                              </td>
                              <td style={{ padding: "9px 14px" }}>
                                <span style={{ padding: "2px 10px", borderRadius: 999, fontSize: ".78rem", fontWeight: 700, background: rc.bg, color: rc.color }}>
                                  {rc.label}
                                </span>
                              </td>
                              <td style={{ padding: "9px 14px", color: "#475569", maxWidth: 260, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={log.detail}>
                                {log.detail || <span style={{ color: "#94a3b8" }}>—</span>}
                              </td>
                              <td style={{ padding: "9px 14px", textAlign: "center", color: "#64748b" }}>
                                {log.engine_count ?? <span style={{ color: "#94a3b8" }}>—</span>}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  {/* Pagination controls */}
                  {scanLogsCount > 50 && (
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginTop: 14, flexWrap: "wrap", gap: 10 }}>
                      <span style={{ fontSize: ".8rem", color: "#64748b" }}>
                        Page {scanLogsPage} of {Math.ceil(scanLogsCount / 50)} &mdash; {scanLogsCount} total
                      </span>
                      <div style={{ display: "flex", gap: 8 }}>
                        <button
                          disabled={!scanLogsPrev}
                          onClick={() => { const p = scanLogsPage - 1; setScanLogsPage(p); loadScanLogs(p); }}
                          style={{ padding: "6px 14px", borderRadius: 8, border: "1px solid #dbe2ee", background: scanLogsPrev ? "#fff" : "#f8fafc", color: scanLogsPrev ? "#234395" : "#94a3b8", fontWeight: 700, cursor: scanLogsPrev ? "pointer" : "default", fontSize: ".83rem" }}
                        >
                          ← Prev
                        </button>
                        <button
                          disabled={!scanLogsNext}
                          onClick={() => { const p = scanLogsPage + 1; setScanLogsPage(p); loadScanLogs(p); }}
                          style={{ padding: "6px 14px", borderRadius: 8, border: "1px solid #dbe2ee", background: scanLogsNext ? "#fff" : "#f8fafc", color: scanLogsNext ? "#234395" : "#94a3b8", fontWeight: 700, cursor: scanLogsNext ? "pointer" : "default", fontSize: ".83rem" }}
                        >
                          Next →
                        </button>
                      </div>
                    </div>
                  )}
                  </>
                )}
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}
