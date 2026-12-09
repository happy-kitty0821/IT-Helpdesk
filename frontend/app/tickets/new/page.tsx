"use client";

import { Suspense } from "react";
import { useEffect, useState } from "react";
import { motion } from "motion/react";
import { ArrowLeft, CheckCircle2, Info } from "lucide-react";
import Link from "next/link";
import { SiteHeader } from "@/components/site-header";
import { DynamicField } from "@/components/dynamic-field";
import { CharCount } from "@/components/char-count";
import { type FieldDefinition, type Service, fallbackServices } from "@/lib/services";
import { csrfToken } from "@/lib/auth";
import { fadeUp, scalePop, staggerContainer, staggerItem } from "@/lib/animations";

// ── Constants ──────────────────────────────────────────────────────────────

// Hard limits — overridden at runtime by settings from /api/v1/admin/settings/ticket-form/
const DEFAULT_SUBJECT_MAX     = 150;
const DEFAULT_SUBJECT_MIN     = 5;
const DEFAULT_DESCRIPTION_MAX = 5000;
const DEFAULT_DESCRIPTION_MIN = 20;

// ── Form settings type ──────────────────────────────────────────────────────

interface FormSettings {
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
}

const DEFAULT_FORM_SETTINGS: FormSettings = {
  subject_visible: true,  subject_required: true,
  subject_min_len: DEFAULT_SUBJECT_MIN, subject_max_len: DEFAULT_SUBJECT_MAX,
  description_visible: true, description_required: true,
  description_min_len: DEFAULT_DESCRIPTION_MIN, description_max_len: DEFAULT_DESCRIPTION_MAX,
  impact_visible: true, impact_required: true,
};

// ── Types ──────────────────────────────────────────────────────────────────

// Files can't be stored in sessionStorage, so PendingTicket only holds serialisable values
type SerialiseableValues = Record<string, string | boolean>;
type ExtraValues = Record<string, string | boolean | File | null>;

interface PendingTicket {
  categoryId: number | undefined;
  subject: string;
  description: string;
  priority: string;
  extraValues: SerialiseableValues;
}

const MAX_FILE_BYTES = 10 * 1024 * 1024; // 10 MB

// ── Component ──────────────────────────────────────────────────────────────

function NewTicketForm() {
  const [categories, setCategories] = useState<Service[]>([]);
  const [selectedCategory, setSelectedCategory] = useState<Service | null>(null);
  const [extraValues, setExtraValues] = useState<ExtraValues>({});
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const [subject, setSubject] = useState("");
  const [description, setDescription] = useState("");
  const [priority, setPriority] = useState("p3");

  const [generalError, setGeneralError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState<{ reference: string } | null>(null);

  const [holidayLabel, setHolidayLabel] = useState<string | null>(null);
  // Form settings from admin
  const [fs, setFs] = useState<FormSettings>(DEFAULT_FORM_SETTINGS);

  // ── Mount: fetch categories, restore sessionStorage ────────────────────

  useEffect(() => {
    let mounted = true;

    async function init() {
      let liveCategories: Service[] = fallbackServices;
      try {
        const res = await fetch("/api/v1/services/", { credentials: "include" });
        if (res.ok) {
          const data = await res.json();
          if (Array.isArray(data) && data.length > 0) liveCategories = data as Service[];
        }
      } catch { /* keep fallback */ }

      if (!mounted) return;
      setCategories(liveCategories);

      // Fetch form settings (no auth required — public endpoint)
      try {
        const fsRes = await fetch("/api/v1/admin/settings/ticket-form/", { cache: "no-store" });
        if (fsRes.ok && mounted) {
          const fsData = await fsRes.json() as Partial<FormSettings>;
          setFs({ ...DEFAULT_FORM_SETTINGS, ...fsData });
        }
      } catch { /* keep defaults */ }


      // Fetch holiday info — best-effort, reuses the public site-settings endpoint
      try {
        const siteRes = await fetch("/api/v1/settings/site/", { cache: "no-store" });
        if (siteRes.ok && mounted) {
          const siteData = await siteRes.json() as { holidays?: { label: string; start: string; end: string }[] };
          if (Array.isArray(siteData.holidays)) {
            const nstOffset = (5 * 60 + 45) * 60 * 1000;
            const today = new Date(Date.now() + nstOffset).toISOString().slice(0, 10);
            const active = siteData.holidays.find(
              (h) => h.start && h.end && h.start <= today && today <= h.end
            );
            if (active && mounted) setHolidayLabel(active.label);
          }
        }
      } catch { /* holiday check is best-effort */ }
      // Pre-select from ?service=slug
      const serviceSlug = new URLSearchParams(window.location.search).get("service");
      if (serviceSlug) {
        const match = liveCategories.find((c) => c.slug === serviceSlug) ?? null;
        if (match) setSelectedCategory(match);
      }

      // Restore pending_ticket from sessionStorage (no files — they can't be stored)
      try {
        const raw = sessionStorage.getItem("pending_ticket");
        if (raw) {
          const pending: PendingTicket = JSON.parse(raw);
          if (pending.subject)     setSubject(pending.subject);
          if (pending.description) setDescription(pending.description);
          if (pending.priority)    setPriority(pending.priority);
          if (pending.extraValues) setExtraValues(pending.extraValues);
          if (pending.categoryId !== undefined) {
            const match = liveCategories.find((c) => c.id === pending.categoryId) ?? null;
            setSelectedCategory(match);
          }

          const autoSubmit = sessionStorage.getItem("pending_ticket_autosubmit") === "true";
          if (autoSubmit) {
            sessionStorage.removeItem("pending_ticket_autosubmit");
            try {
              const meRes = await fetch("/api/v1/auth/me/", { credentials: "include" });
              const meData = await meRes.json().catch(() => ({}));
              if (mounted && meData && typeof meData === "object" && "id" in meData) {
                await doSubmit({
                  cats: liveCategories,
                  pendingCategoryId: pending.categoryId,
                  pendingSubject: pending.subject,
                  pendingDescription: pending.description,
                  pendingPriority: pending.priority,
                  pendingExtraValues: pending.extraValues,
                  setSubmitting: mounted ? setSubmitting : () => {},
                  setFieldErrors: mounted ? setFieldErrors : () => {},
                  setGeneralError: mounted ? setGeneralError : () => {},
                  setSubmitted: mounted ? setSubmitted : () => {},
                });
              }
            } catch { /* ignore auto-submit failure */ }
          }
        }
      } catch { /* ignore corrupt sessionStorage */ }
    }

    init();
    return () => { mounted = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── Category change ────────────────────────────────────────────────────

  function handleCategoryChange(e: React.ChangeEvent<HTMLSelectElement>) {
    const id = Number(e.target.value);
    const cat = categories.find((c) => c.id === id) ?? null;
    setSelectedCategory(cat);
    setExtraValues({});
    setFieldErrors({});
  }

  const sortedFields: FieldDefinition[] = selectedCategory
    ? [...selectedCategory.form_schema].sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
    : [];

  // ── Client-side validation ─────────────────────────────────────────────

  function validateFields(schema: FieldDefinition[], values: ExtraValues): Record<string, string> {
    const errors: Record<string, string> = {};

    // Built-in field validation driven by settings
    if (fs.subject_visible && fs.subject_required) {
      if (!subject.trim()) errors["__subject"] = "Subject is required.";
      else if (subject.trim().length < fs.subject_min_len)
        errors["__subject"] = `Subject must be at least ${fs.subject_min_len} characters.`;
    }
    if (fs.description_visible && fs.description_required) {
      if (!description.trim()) errors["__description"] = "Description is required.";
      else if (description.trim().length < fs.description_min_len)
        errors["__description"] = `Description must be at least ${fs.description_min_len} characters.`;
    }

    for (const field of schema) {
      if (!field.required) continue;
      const val = values[field.key];

      if (field.type === "file") {
        if (!val || !(val instanceof File)) {
          errors[field.key] = "Please upload a file for this field.";
        } else if (val.size > MAX_FILE_BYTES) {
          errors[field.key] = "File exceeds the 10 MB limit. Please choose a smaller file.";
        }
      } else if (field.type === "checkbox") {
        if (val === undefined || val === null) {
          errors[field.key] = "This field is required.";
        }
      } else {
        if (!val || (typeof val === "string" && val.trim() === "")) {
          errors[field.key] = "This field is required.";
        }
      }
    }
    return errors;
  }

  // ── Submit ─────────────────────────────────────────────────────────────

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();

    const errors = validateFields(sortedFields, extraValues);
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      return;
    }

    setSubmitting(true);
    try {
      await doSubmit({
        cats: categories,
        pendingCategoryId: selectedCategory?.id,
        pendingSubject: subject,
        pendingDescription: description,
        pendingPriority: priority,
        pendingExtraValues: extraValues,
        setSubmitting,
        setFieldErrors,
        setGeneralError,
        setSubmitted,
      });
    } finally {
      setSubmitting(false);
    }
  }

  // ── Confirmation screen ────────────────────────────────────────────────

  if (submitted) {
    return (
      <>
        <SiteHeader />
        <main className="form-page shell">
          <motion.div
            className="ticket-confirmation"
            variants={staggerContainer}
            initial="hidden"
            animate="show"
          >
            <motion.div variants={scalePop}><CheckCircle2 aria-hidden="true" /></motion.div>
            <motion.h1 variants={fadeUp}>Request submitted</motion.h1>
            <motion.p variants={fadeUp}>Your reference number is <strong>{submitted.reference}</strong></motion.p>
            <motion.p variants={fadeUp}>The IT team will review your request and respond as soon as possible.</motion.p>
            <motion.div variants={fadeUp}><Link href="/" className="primary-button">Back to home</Link></motion.div>
          </motion.div>
        </main>
      </>
    );
  }

  // ── Main form ──────────────────────────────────────────────────────────

  return (
    <>
      <SiteHeader />
      <main className="form-page shell">
        <Link href="/" className="back-link">
          <ArrowLeft aria-hidden="true" /> Back to services
        </Link>
        <motion.div className="form-layout" variants={staggerContainer} initial="hidden" animate="show">
          <motion.section variants={staggerItem}>
            <p className="eyebrow">New support request</p>
            <h1>Tell us what happened</h1>
            <p className="form-intro">
              Share enough detail for the IT team to understand the issue. Never include your
              password or verification code.
            </p>

            {generalError && (
              <p className="form-message" role="alert">{generalError}</p>
            )}

            {/* Holiday notice — fetched server-side by the parent; passed as a prop */}
            {holidayLabel && (
              <div style={{
                display: "flex", gap: 10, alignItems: "flex-start",
                background: "#fef3c7", border: "1px solid #fcd34d",
                borderRadius: 10, padding: "12px 14px", marginBottom: 4,
              }}>
                <span style={{ fontSize: "1.1rem", flexShrink: 0 }} aria-hidden="true">🏖️</span>
                <p style={{ margin: 0, fontSize: ".84rem", color: "#78350f", lineHeight: 1.6 }}>
                  <strong>College is currently closed</strong> — {holidayLabel}.
                  You can still submit your request and our team will respond when
                  normal operations resume.
                </p>
              </div>
            )}

            <form className="ticket-form" onSubmit={handleSubmit} noValidate>
              {/* Service category */}
              <label>
                Service category
                <select name="category" required value={selectedCategory?.id ?? ""} onChange={handleCategoryChange}>
                  <option value="" disabled>Select a service</option>
                  {categories.map((cat) => (
                    <option key={cat.id} value={cat.id}>{cat.name}</option>
                  ))}
                </select>
              </label>

              {/* Subject */}
              {fs.subject_visible && (
                <div>
                  <label htmlFor="new-subject">
                    Subject
                    {!fs.subject_required && <span style={{ color: "#94a3b8", fontWeight: 400, fontSize: ".8rem", marginLeft: 6 }}>(optional)</span>}
                  </label>
                  <input
                    id="new-subject"
                    name="subject" value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                    minLength={fs.subject_required ? fs.subject_min_len : undefined}
                    maxLength={fs.subject_max_len}
                    required={fs.subject_required}
                    placeholder="A short summary of the issue"
                  />
                  <CharCount
                    current={subject.length}
                    max={fs.subject_max_len}
                    hint={fs.subject_required ? `Minimum ${fs.subject_min_len} characters` : undefined}
                  />
                  {fieldErrors["__subject"] && (
                    <span role="alert" className="field-error">{fieldErrors["__subject"]}</span>
                  )}
                </div>
              )}

              {/* Dynamic fields */}
              {sortedFields.map((field) => (
                <DynamicField
                  key={field.key}
                  field={field}
                  value={extraValues[field.key] ?? (field.type === "checkbox" ? false : field.type === "file" ? null : "")}
                  onChange={(key, val) => setExtraValues((prev) => ({ ...prev, [key]: val }))}
                  error={fieldErrors[field.key]}
                />
              ))}

              {/* Description */}
              {fs.description_visible && (
                <div>
                  <label htmlFor="new-description">
                    Description
                    {!fs.description_required && <span style={{ color: "#94a3b8", fontWeight: 400, fontSize: ".8rem", marginLeft: 6 }}>(optional)</span>}
                  </label>
                  <textarea
                    id="new-description"
                    name="description" value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    minLength={fs.description_required ? fs.description_min_len : undefined}
                    maxLength={fs.description_max_len}
                    required={fs.description_required}
                    rows={7}
                    placeholder="What were you trying to do, and what happened instead?"
                  />
                  <CharCount
                    current={description.length}
                    max={fs.description_max_len}
                    hint={fs.description_required && description.length < fs.description_min_len
                      ? `Minimum ${fs.description_min_len} characters`
                      : undefined}
                  />
                  {fieldErrors["__description"] && (
                    <span role="alert" className="field-error">{fieldErrors["__description"]}</span>
                  )}
                </div>
              )}

              {/* Priority */}
              {fs.impact_visible && (
                <label>
                  Impact
                  {!fs.impact_required && <span style={{ color: "#94a3b8", fontWeight: 400, fontSize: ".8rem", marginLeft: 6 }}>(optional)</span>}
                  <select name="priority" value={priority} onChange={(e) => setPriority(e.target.value)} required={fs.impact_required}>
                    <option value="p3">Only I am affected</option>
                    <option value="p2">Several people are affected</option>
                    <option value="p1">Teaching or a campus service is stopped</option>
                    <option value="p4">Advice or a planned request</option>
                  </select>
                </label>
              )}

              <button className="primary-button" type="submit" disabled={submitting}>
                {submitting ? "Submitting…" : "Submit request"}
              </button>
            </form>
          </motion.section>

          <motion.aside className="privacy-note" variants={staggerItem}>
            <Info aria-hidden="true" />
            <div>
              <h2>Before you submit</h2>
              <p>
                Do not add passwords, one-time codes, licence keys, or CCTV footage. Sensitive
                requests are restricted to authorized staff.
              </p>
            </div>
          </motion.aside>
        </motion.div>
      </main>
    </>
  );
}

// ── Default export with Suspense boundary ─────────────────────────────────────

export default function NewTicketPage() {
  return (
    <Suspense fallback={null}>
      <NewTicketForm />
    </Suspense>
  );
}

// ── Standalone submit helper ───────────────────────────────────────────────

interface DoSubmitArgs {
  cats: Service[];
  pendingCategoryId: number | undefined;
  pendingSubject: string;
  pendingDescription: string;
  pendingPriority: string;
  pendingExtraValues: ExtraValues;
  setSubmitting: (v: boolean) => void;
  setFieldErrors: (v: Record<string, string>) => void;
  setGeneralError: (v: string | null) => void;
  setSubmitted: (v: { reference: string }) => void;
}

async function doSubmit({
  cats,
  pendingCategoryId,
  pendingSubject,
  pendingDescription,
  pendingPriority,
  pendingExtraValues,
  setSubmitting,
  setFieldErrors,
  setGeneralError,
  setSubmitted,
}: DoSubmitArgs) {
  setSubmitting(true);
  setGeneralError(null);

  try {
    // 1. Auth check
    let authenticated = false;
    try {
      const meRes = await fetch("/api/v1/auth/me/", { credentials: "include" });
      const meData = await meRes.json().catch(() => ({}));
      authenticated = meData && typeof meData === "object" && "id" in meData;
    } catch { authenticated = false; }

    if (!authenticated) {
      // Persist serialisable fields only (no File objects) and redirect to login
      const serialisable: SerialiseableValues = {};
      for (const [k, v] of Object.entries(pendingExtraValues)) {
        if (typeof v === "string" || typeof v === "boolean") serialisable[k] = v;
      }
      const payload: PendingTicket = {
        categoryId: pendingCategoryId,
        subject: pendingSubject,
        description: pendingDescription,
        priority: pendingPriority,
        extraValues: serialisable,
      };
      sessionStorage.setItem("pending_ticket", JSON.stringify(payload));
      sessionStorage.setItem("pending_ticket_autosubmit", "true");
      window.location.assign("/login");
      return;
    }

    // 2. Check whether any file fields have File values
    const fileEntries = Object.entries(pendingExtraValues).filter(
      ([, v]) => v instanceof File
    ) as [string, File][];

    const token = await csrfToken();

    let res: Response;

    if (fileEntries.length > 0) {
      // 3a. Multipart submission when files are present
      //     extra_fields JSON is sent as a string; files as individual parts
      const nonFileExtra: SerialiseableValues = {};
      for (const [k, v] of Object.entries(pendingExtraValues)) {
        if (!(v instanceof File) && v !== null) {
          nonFileExtra[k] = v as string | boolean;
        }
      }

      const form = new FormData();
      form.append("category", String(pendingCategoryId));
      form.append("subject", pendingSubject);
      form.append("description", pendingDescription);
      form.append("priority", pendingPriority);
      form.append("extra_fields", JSON.stringify(nonFileExtra));
      for (const [key, file] of fileEntries) {
        form.append(key, file, file.name);
      }

      res = await fetch("/api/v1/tickets/", {
        method: "POST",
        credentials: "include",
        headers: { "X-CSRFToken": token },
        // No Content-Type header — browser sets it with boundary for multipart
        body: form,
      });
    } else {
      // 3b. JSON submission when no files
      const nonNullExtra: SerialiseableValues = {};
      for (const [k, v] of Object.entries(pendingExtraValues)) {
        if (v !== null) nonNullExtra[k] = v as string | boolean;
      }

      res = await fetch("/api/v1/tickets/", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json", "X-CSRFToken": token },
        body: JSON.stringify({
          category: pendingCategoryId,
          subject: pendingSubject,
          description: pendingDescription,
          priority: pendingPriority,
          extra_fields: nonNullExtra,
        }),
      });
    }

    const data = await res.json().catch(() => ({})) as Record<string, unknown>;

    if (res.ok) {
      sessionStorage.removeItem("pending_ticket");
      sessionStorage.removeItem("pending_ticket_autosubmit");
      setSubmitted({ reference: data.reference as string });
      return;
    }

    if (res.status === 400 && data.extra_fields && typeof data.extra_fields === "object") {
      const serverErrors: Record<string, string> = {};
      for (const [key, msg] of Object.entries(data.extra_fields as Record<string, unknown>)) {
        serverErrors[key] = Array.isArray(msg) ? (msg[0] as string) : String(msg);
      }
      setFieldErrors(serverErrors);
      return;
    }

    const detail =
      typeof data.detail === "string"
        ? data.detail
        : "Your request could not be submitted. Please try again.";
    setGeneralError(detail);
  } catch {
    setGeneralError("A network error occurred. Please check your connection and try again.");
  } finally {
    setSubmitting(false);
  }
}
