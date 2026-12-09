import type { Metadata } from "next";
import { ArrowRight, BookOpen, Clock3, Search, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { AnnouncementModal } from "@/components/announcement-modal";
import { HeroAnimations } from "@/components/hero-animations";
import { ResourceStripAnimated } from "@/components/resource-strip-animated";
import { ServiceSection } from "@/components/service-section";
import { SiteHeader } from "@/components/site-header";

// ── Office-hours helpers ──────────────────────────────────────────────────────

interface OfficeHourRow { day: string; hours: string; }
interface HolidayRow   { label: string; start: string; end: string; }

/** Map day names to JS getDay() values (0 = Sunday). */
const DAY_INDEX: Record<string, number> = {
  sunday: 0, monday: 1, tuesday: 2, wednesday: 3,
  thursday: 4, friday: 5, saturday: 6,
};

/**
 * Parse "10:00 AM" / "4:00 PM" style time strings into minutes since midnight.
 * Returns null if the string doesn't match.
 */
function parseTime(t: string): number | null {
  const m = t.trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  if (!m) return null;
  let h = parseInt(m[1], 10);
  const min = parseInt(m[2], 10);
  const period = m[3].toUpperCase();
  if (period === "PM" && h !== 12) h += 12;
  if (period === "AM" && h === 12) h = 0;
  return h * 60 + min;
}

/**
 * Determine whether the current Nepal time (UTC+5:45) falls inside any open
 * office-hours slot from the provided rows.
 *
 * Nepal Standard Time is UTC+5:45 (offset = 5*60+45 = 345 minutes).
 */
function isWithinOfficeHours(rows: OfficeHourRow[]): boolean {
  // Current time in Asia/Kathmandu (NST = UTC+5:45)
  const nowUtcMs  = Date.now();
  const nstOffset = (5 * 60 + 45) * 60 * 1000; // 345 min in ms
  const nstDate   = new Date(nowUtcMs + nstOffset);

  const dayOfWeek   = nstDate.getUTCDay();          // 0 = Sunday
  const minuteOfDay = nstDate.getUTCHours() * 60 + nstDate.getUTCMinutes();

  for (const row of rows) {
    // Match today's row by day name
    if (DAY_INDEX[row.day.toLowerCase()] !== dayOfWeek) continue;

    const hrs = row.hours.trim();
    if (!hrs || hrs.toLowerCase() === "closed") return false;

    // Parse "HH:MM AM – HH:MM PM"
    const parts = hrs.split(/[–—-]/); // en-dash, em-dash, or hyphen
    if (parts.length !== 2) continue;
    const start = parseTime(parts[0]);
    const end   = parseTime(parts[1]);
    if (start === null || end === null) continue;

    return minuteOfDay >= start && minuteOfDay < end;
  }
  return false; // no matching row → assume closed
}

/** Fetch office hours + holidays from SiteSettings; returns fallback on error. */
async function getSiteSchedule(): Promise<{ officeHours: OfficeHourRow[]; holidays: HolidayRow[] }> {
  const FALLBACK_HOURS: OfficeHourRow[] = [
    { day: "Sunday",    hours: "10:00 AM – 4:00 PM" },
    { day: "Monday",    hours: "10:00 AM – 4:00 PM" },
    { day: "Tuesday",   hours: "10:00 AM – 4:00 PM" },
    { day: "Wednesday", hours: "10:00 AM – 4:00 PM" },
    { day: "Thursday",  hours: "10:00 AM – 4:00 PM" },
    { day: "Friday",    hours: "10:00 AM – 4:00 PM" },
    { day: "Saturday",  hours: "Closed" },
  ];
  try {
    const res = await fetch(`${process.env.DJANGO_INTERNAL_URL ?? "http://127.0.0.1:8000"}/api/v1/settings/site/`, { cache: "no-store" });
    if (!res.ok) return { officeHours: FALLBACK_HOURS, holidays: [] };
    const data = await res.json() as { office_hours?: OfficeHourRow[]; holidays?: HolidayRow[] };
    const rows = data.office_hours;
    return {
      officeHours: Array.isArray(rows) && rows.length > 0 ? rows : FALLBACK_HOURS,
      holidays:    Array.isArray(data.holidays) ? data.holidays : [],
    };
  } catch {
    return { officeHours: FALLBACK_HOURS, holidays: [] };
  }
}

/** Return the active holiday if today falls within any holiday period, else null. */
function getActiveHoliday(holidays: HolidayRow[]): HolidayRow | null {
  // Use Nepal Standard Time (UTC+5:45)
  const nstOffset = (5 * 60 + 45) * 60 * 1000;
  const nstDate   = new Date(Date.now() + nstOffset);
  const today     = nstDate.toISOString().slice(0, 10); // YYYY-MM-DD in NST
  for (const h of holidays) {
    if (h.start && h.end && h.start <= today && today <= h.end) return h;
  }
  return null;
}

// ── Server-side search helpers ────────────────────────────────────────────────

interface GuideResult {
  id: number; title: string; slug: string; summary: string;
  pdf_url: string | null; tags: string[];
}
interface SoftwareResult {
  id: number; title: string; description: string;
  os: string; version: string; file_url: string | null; download_url: string;
}

async function searchGuides(q: string): Promise<GuideResult[]> {
  if (!q.trim()) return [];
  try {
    const base = process.env.DJANGO_INTERNAL_URL ?? "http://127.0.0.1:8000";
    const res = await fetch(`${base}/api/v1/guides/?q=${encodeURIComponent(q)}`, {
      cache: "no-store",
    });
    if (!res.ok) return [];
    return (await res.json()) as GuideResult[];
  } catch { return []; }
}

async function searchSoftware(q: string): Promise<SoftwareResult[]> {
  if (!q.trim()) return [];
  try {
    const base = process.env.DJANGO_INTERNAL_URL ?? "http://127.0.0.1:8000";
    const res = await fetch(`${base}/api/v1/software/?q=${encodeURIComponent(q)}`, {
      cache: "no-store",
    });
    if (!res.ok) return [];
    return (await res.json()) as SoftwareResult[];
  } catch { return []; }
}

// ── Per-page metadata ─────────────────────────────────────────────────────────
export const metadata: Metadata = {
  title: "IIC IT & NOC Helpdesk",
  description:
    "Report an issue, track your request, or find a guide. IT and NOC support for Itahari International College students and staff.",
  alternates: { canonical: "/" },
  openGraph: {
    url:   "/",
    title: "IIC IT & NOC Helpdesk",
  },
};

// ── JSON-LD structured data ────────────────────────────────────────────────────
const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL
  ?? process.env.NEXT_PUBLIC_DJANGO_URL
  ?? "https://ithelpdesk-iic.cloud-dev.tech";

const jsonLd = {
  "@context":  "https://schema.org",
  "@graph": [
    {
      "@type":       "Organization",
      "@id":         `${SITE_URL}/#organization`,
      "name":        "Itahari International College",
      "url":         "https://iic.edu.np",
      "description": "A leading IT-focused college in Itahari, Nepal.",
      "contactPoint": {
        "@type":       "ContactPoint",
        "contactType": "technical support",
        "url":         `${SITE_URL}/tickets/new`,
        "availableLanguage": ["English", "Nepali"],
      },
    },
    {
      "@type":           "WebSite",
      "@id":             `${SITE_URL}/#website`,
      "url":             SITE_URL,
      "name":            "IIC IT & NOC Helpdesk",
      "description":     "IT support, service requests, and self-service guides for Itahari International College.",
      "publisher":       { "@id": `${SITE_URL}/#organization` },
      "potentialAction": {
        "@type":       "SearchAction",
        "target":      {
          "@type":       "EntryPoint",
          "urlTemplate": `${SITE_URL}/?q={search_term_string}`,
        },
        "query-input": "required name=search_term_string",
      },
    },
  ],
};

// ── Page ──────────────────────────────────────────────────────────────────────
export default async function Home({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { q = "" } = await searchParams;
  const { officeHours, holidays } = await getSiteSchedule();
  const activeHoliday = getActiveHoliday(holidays);
  const isOpen = !activeHoliday && isWithinOfficeHours(officeHours);

  // Fetch guide and software search results server-side when a query is present.
  // Runs in parallel with each other (both start simultaneously).
  const [guides, software] = q.trim()
    ? await Promise.all([searchGuides(q), searchSoftware(q)])
    : [[] as GuideResult[], [] as SoftwareResult[]];

  return (
    <>
      <SiteHeader />

      {/* Structured data */}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />

      <main>
        {/* ── Hero ── */}
        <section className="hero shell" aria-labelledby="page-title">
          {/* Animated wrapper handles entry animations for hero children */}
          <HeroAnimations>
            <div className="hero-copy">
              <span className="system-state" style={isOpen ? undefined : {
                background: "#fef2f2",
                color: "#b91c1c",
                borderColor: "color-mix(in srgb, #b91c1c 28%, transparent)",
              }}>
                <i aria-hidden="true" style={isOpen ? undefined : { background: "#b91c1c" }} />
                {activeHoliday
                  ? `College closed — ${activeHoliday.label}`
                  : isOpen
                    ? "IT support is available during college hours"
                    : "Outside office hours — tickets may not get an immediate response"}
              </span>

              <h1 id="page-title">What can we help you with?</h1>
              <p>
                Report an issue, follow your request, or find a trusted guide from the IIC IT &amp; NOC team.
              </p>
              <form className="help-search" action="/" method="get">
                <Search aria-hidden="true" />
                <label className="sr-only" htmlFor="help-query">Search help</label>
                <input
                  id="help-query" name="q" type="search"
                  defaultValue={q}
                  placeholder="Search Wi-Fi, email, software…"
                />
                <button type="submit">Search</button>
              </form>
            </div>

            <aside className="quick-panel" aria-label="Quick help">
              <span className="panel-kicker">Need support now?</span>
              <h2>Start with the right request.</h2>
              <p>Choose a service and we&apos;ll route it to the right IT team.</p>
              <Link href="#services">View services <ArrowRight aria-hidden="true" /></Link>
              <div className="trust-row">
                <ShieldCheck aria-hidden="true" />
                <span>Your request is visible only to authorized staff.</span>
              </div>
            </aside>
          </HeroAnimations>
        </section>

        {/* ── Holiday banner ── */}
        {activeHoliday && (
          <div style={{
            background: "#fef3c7", borderTop: "3px solid #f59e0b",
            padding: "14px 0",
          }}>
            <div className="shell" style={{ display: "flex", alignItems: "center", gap: 12 }}>
              <span style={{ fontSize: "1.2rem" }} aria-hidden="true">🏖️</span>
              <div>
                <strong style={{ color: "#92400e", fontSize: ".92rem" }}>
                  College closed — {activeHoliday.label}
                </strong>
                <p style={{ margin: "2px 0 0", fontSize: ".82rem", color: "#78350f" }}>
                  You can still submit tickets. Our team will respond when normal
                  operations resume on{" "}
                  <strong>
                    {new Intl.DateTimeFormat("en-GB", { dateStyle: "long" }).format(
                      new Date(activeHoliday.end + "T00:00:00")
                    )}
                  </strong>.
                </p>
              </div>
            </div>
          </div>
        )}

        {/* ── Services ── */}
        <section className="services-section" id="services" aria-labelledby="services-heading">
          <div className="shell">
            <div className="section-heading">
              <div>
                <p className="eyebrow">Support services</p>
                <h2 id="services-heading">Choose what you need</h2>
              </div>
              <p>Sign-in is required for most requests. Account recovery stays available when you are locked out.</p>
            </div>
            {q && (
              <p className="search-summary" role="status">
                Showing results for &ldquo;{q}&rdquo;
              </p>
            )}
            <ServiceSection initialQuery={q} />
          </div>
        </section>

        {/* ── Guide + Software search results (only shown when q is present) ── */}
        {q.trim() && (guides.length > 0 || software.length > 0) && (
          <section className="services-section" aria-label="Search results — guides and software">
            <div className="shell">
              {guides.length > 0 && (
                <>
                  <div className="section-heading" style={{ marginBottom: 18 }}>
                    <div>
                      <p className="eyebrow">Help guides</p>
                      <h2>
                        {guides.length} guide{guides.length !== 1 ? "s" : ""} matching &ldquo;{q}&rdquo;
                      </h2>
                    </div>
                  </div>
                  <div style={{ display: "grid", gap: 12, marginBottom: 32 }}>
                    {guides.map((g) => (
                      <a
                        key={g.id}
                        href={`/help/${g.slug}`}
                        style={{
                          display: "flex", alignItems: "flex-start", gap: 16,
                          background: "#fff", border: "1px solid #e2e8f0",
                          borderRadius: 14, padding: "16px 20px",
                          textDecoration: "none", color: "inherit",
                          transition: "border-color 140ms, box-shadow 140ms",
                        }}
                      >
                        <BookOpen
                          size={20}
                          style={{ color: "#234395", flexShrink: 0, marginTop: 2 }}
                          aria-hidden="true"
                        />
                        <div style={{ minWidth: 0 }}>
                          <p style={{ margin: "0 0 4px", fontWeight: 700, fontSize: ".95rem", color: "#1e293b" }}>
                            {g.title}
                          </p>
                          <p style={{ margin: 0, fontSize: ".83rem", color: "#64748b", lineHeight: 1.5 }}>
                            {g.summary}
                          </p>
                          {g.tags?.length > 0 && (
                            <div style={{ display: "flex", gap: 6, marginTop: 8, flexWrap: "wrap" }}>
                              {g.tags.slice(0, 4).map((tag) => (
                                <span key={tag} style={{
                                  fontSize: ".72rem", fontWeight: 700, padding: "2px 8px",
                                  borderRadius: 999, background: "#eef2ff", color: "#3730a3",
                                }}>
                                  {tag}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                        {g.pdf_url && (
                          <span style={{
                            flexShrink: 0, fontSize: ".75rem", fontWeight: 700,
                            background: "#f0fdf4", color: "#166534",
                            padding: "4px 10px", borderRadius: 999,
                          }}>
                            PDF
                          </span>
                        )}
                      </a>
                    ))}
                  </div>
                </>
              )}

              {software.length > 0 && (
                <>
                  <div className="section-heading" style={{ marginBottom: 18 }}>
                    <div>
                      <p className="eyebrow">Software catalogue</p>
                      <h2>
                        {software.length} item{software.length !== 1 ? "s" : ""} matching &ldquo;{q}&rdquo;
                      </h2>
                    </div>
                  </div>
                  <div style={{ display: "grid", gap: 12 }}>
                    {software.map((sw) => (
                      <a
                        key={sw.id}
                        href="/software"
                        style={{
                          display: "flex", alignItems: "flex-start", gap: 16,
                          background: "#fff", border: "1px solid #e2e8f0",
                          borderRadius: 14, padding: "16px 20px",
                          textDecoration: "none", color: "inherit",
                          transition: "border-color 140ms",
                        }}
                      >
                        <ArrowRight
                          size={18}
                          style={{ color: "#234395", flexShrink: 0, marginTop: 3 }}
                          aria-hidden="true"
                        />
                        <div style={{ minWidth: 0 }}>
                          <p style={{ margin: "0 0 4px", fontWeight: 700, fontSize: ".95rem", color: "#1e293b" }}>
                            {sw.title}
                          </p>
                          <p style={{ margin: 0, fontSize: ".83rem", color: "#64748b", lineHeight: 1.5 }}>
                            {sw.description}
                          </p>
                          {(sw.os || sw.version) && (
                            <p style={{ margin: "6px 0 0", fontSize: ".77rem", color: "#94a3b8" }}>
                              {[sw.os, sw.version].filter(Boolean).join(" · ")}
                            </p>
                          )}
                        </div>
                      </a>
                    ))}
                  </div>
                </>
              )}
            </div>
          </section>
        )}

        {/* ── Guide + Software search results — no matches ── */}
        {q.trim() && guides.length === 0 && software.length === 0 && (
          <section className="services-section" aria-live="polite">
            <div className="shell">
              <p style={{ color: "#64748b", fontSize: ".9rem" }}>
                No guides or software found for &ldquo;{q}&rdquo;.{" "}
                <a href="/#services" style={{ color: "#234395", fontWeight: 700 }}>
                  Clear search
                </a>
              </p>
            </div>
          </section>
        )}

        {/* ── Resource strip ── */}
        <ResourceStripAnimated>
          <article>
            <BookOpen aria-hidden="true" />
            <div>
              <h2>Guides &amp; software</h2>
              <p>Read approved setup instructions and find software resources.</p>
            </div>
            <span className="resource-links">
              <Link href="/help">Guides</Link>
              <Link href="/software">Software</Link>
            </span>
          </article>
          <article id="status">
            <Clock3 aria-hidden="true" />
            <div>
              <h2>Service status</h2>
              <p>All published services currently show their latest available status.</p>
            </div>
            <strong><i aria-hidden="true" /> Operational</strong>
          </article>
        </ResourceStripAnimated>
      </main>

      {/* Announcement modal — only mounts on /, rendered client-side */}
      <AnnouncementModal />
    </>
  );
}
