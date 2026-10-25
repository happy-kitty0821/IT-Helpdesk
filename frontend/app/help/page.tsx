import type { Metadata } from "next";
import { BookOpen, FileText, Search, Tag } from "lucide-react";
import Link from "next/link";
import { SiteHeader } from "@/components/site-header";
import { getGuides } from "@/lib/content";
import type { Guide } from "@/lib/admin-api";

export const metadata: Metadata = {
  title: "Help Guides",
  description:
    "Browse step-by-step PDF guides from the IIC IT & NOC team — MFA setup, account recovery, Wi-Fi configuration, and more.",
  openGraph: {
    title:       "Help Guides · IIC IT & NOC Helpdesk",
    description: "PDF setup guides and how-to articles from the IIC IT & NOC team.",
    url:         "/help",
  },
  alternates: { canonical: "/help" },
};

// ── Audience banner ───────────────────────────────────────────────────────────

function AudienceBanner({ isAuthenticated }: { isAuthenticated: boolean }) {
  if (isAuthenticated) return null;
  return (
    <div style={{
      background: "#eff6ff", border: "1px solid #bfdbfe", borderRadius: 12,
      padding: "12px 18px", fontSize: ".84rem", color: "#1e40af",
      display: "flex", alignItems: "center", gap: 10, marginBottom: 24,
    }}>
      <BookOpen size={16} aria-hidden="true" style={{ flexShrink: 0 }} />
      <span>
        <strong>Sign in</strong> to access additional guides available to IIC students and staff.{" "}
        <Link href="/login" style={{ fontWeight: 700, color: "#1d4ed8", textDecoration: "underline" }}>
          Sign in
        </Link>
      </span>
    </div>
  );
}

// ── Guide card ────────────────────────────────────────────────────────────────

function GuideCard({ guide, index }: { guide: Guide; index: number }) {
  return (
    <Link
      href={`/help/${guide.slug}`}
      style={{
        display: "flex", flexDirection: "column", gap: 14,
        background: "#fff", border: "1px solid #e2e8f0", borderRadius: 16,
        padding: "20px 22px", textDecoration: "none", color: "inherit",
        transition: "border-color 140ms, box-shadow 140ms",
        animationDelay: `${Math.min(index * 60, 300)}ms`,
      }}
      className="guide-card-link"
    >
      {/* Icon + title row */}
      <div style={{ display: "flex", alignItems: "flex-start", gap: 14 }}>
        <div style={{
          width: 44, height: 44, borderRadius: 12, flexShrink: 0,
          background: "#eef2ff", display: "grid", placeItems: "center",
        }}>
          <FileText size={20} style={{ color: "#4338ca" }} aria-hidden="true" />
        </div>
        <div style={{ minWidth: 0 }}>
          <p style={{ margin: "0 0 4px", fontWeight: 800, fontSize: ".97rem", color: "#1e293b", lineHeight: 1.3 }}>
            {guide.title}
          </p>
          {guide.pdf_url && (
            <span style={{
              fontSize: ".7rem", fontWeight: 700, padding: "2px 7px",
              background: "#dcfce7", color: "#15803d", borderRadius: 999,
            }}>
              PDF
            </span>
          )}
        </div>
      </div>

      {/* Summary */}
      <p style={{ margin: 0, fontSize: ".84rem", color: "#475569", lineHeight: 1.6, flex: 1 }}>
        {guide.summary}
      </p>

      {/* Tags */}
      {guide.tags?.length > 0 && (
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          {guide.tags.slice(0, 5).map((tag) => (
            <span key={tag} style={{
              fontSize: ".71rem", fontWeight: 700, padding: "2px 8px",
              borderRadius: 999, background: "#f1f5f9", color: "#475569",
            }}>
              {tag}
            </span>
          ))}
        </div>
      )}

      {/* Footer: open link */}
      <div style={{
        display: "flex", alignItems: "center", justifyContent: "space-between",
        paddingTop: 12, borderTop: "1px solid #f1f5f9",
        fontSize: ".8rem", fontWeight: 700, color: "#234395",
      }}>
        <span>Open guide →</span>
        {guide.reviewed_at && (
          <span style={{ fontWeight: 400, color: "#94a3b8", fontSize: ".74rem" }}>
            Reviewed {new Intl.DateTimeFormat("en-GB", { dateStyle: "medium" }).format(new Date(guide.reviewed_at))}
          </span>
        )}
      </div>
    </Link>
  );
}

// ── Page ──────────────────────────────────────────────────────────────────────

export default async function HelpPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; tag?: string }>;
}) {
  const { q = "", tag = "" } = await searchParams;
  const allGuides = await getGuides();

  // Client-side filter (guides already audience-filtered by server)
  const query = q.trim().toLowerCase();
  const tagFilter = tag.trim().toLowerCase();

  const filtered = allGuides.filter((g) => {
    const matchesQuery = !query ||
      g.title.toLowerCase().includes(query) ||
      g.summary.toLowerCase().includes(query) ||
      g.tags.some((t) => t.toLowerCase().includes(query));
    const matchesTag = !tagFilter ||
      g.tags.some((t) => t.toLowerCase() === tagFilter);
    return matchesQuery && matchesTag;
  });

  // Collect all unique tags for the filter strip
  const allTags = Array.from(
    new Set(allGuides.flatMap((g) => g.tags.map((t) => t.toLowerCase())))
  ).sort();

  // Check if user might be logged in (server component — can't access cookies directly,
  // but the audience range tells us: if all guides are public, hint is shown)
  const hasNonPublicGuides = allGuides.some(
    (g) => g.audience !== "public" && g.audience !== "all"
  );
  // Show banner only if we have public-only results (server can't read auth cookie here)
  const showBanner = allGuides.length > 0 && !hasNonPublicGuides;

  return (
    <>
      <SiteHeader />
      <main className="catalog-page shell page-enter">

        {/* Header */}
        <header style={{ marginBottom: 32 }}>
          <p className="eyebrow">Self-service library</p>
          <h1>Help guides</h1>
          <p style={{ maxWidth: 560, color: "#475569" }}>
            Open reviewed PDF instructions from the IIC IT &amp; NOC team without leaving the helpdesk.
          </p>
        </header>

        <AudienceBanner isAuthenticated={!showBanner} />

        {/* Search bar */}
        <form
          method="get"
          action="/help"
          style={{ marginBottom: 20, display: "flex", gap: 10, maxWidth: 560 }}
        >
          <div style={{ position: "relative", flex: 1 }}>
            <Search
              size={15}
              aria-hidden="true"
              style={{
                position: "absolute", left: 12, top: "50%",
                transform: "translateY(-50%)", color: "#94a3b8", pointerEvents: "none",
              }}
            />
            <input
              type="search"
              name="q"
              defaultValue={q}
              placeholder="Search guides…"
              aria-label="Search help guides"
              style={{
                width: "100%", padding: "10px 12px 10px 36px",
                border: "1px solid #dbe2ee", borderRadius: 10, fontSize: ".88rem",
                background: "#fff",
              }}
            />
            {tag && <input type="hidden" name="tag" value={tag} />}
          </div>
          <button type="submit" className="primary-button" style={{ flexShrink: 0, padding: "10px 18px" }}>
            Search
          </button>
          {(q || tag) && (
            <a
              href="/help"
              className="secondary-button"
              style={{ flexShrink: 0, padding: "10px 16px", textDecoration: "none" }}
            >
              Clear
            </a>
          )}
        </form>

        {/* Tag filter strip */}
        {allTags.length > 0 && (
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 28 }}>
            <Link
              href={q ? `/help?q=${encodeURIComponent(q)}` : "/help"}
              style={{
                padding: "5px 14px", borderRadius: 999, fontSize: ".78rem", fontWeight: 700,
                textDecoration: "none",
                background: !tagFilter ? "#234395" : "#f1f5f9",
                color:      !tagFilter ? "#fff"    : "#475569",
                border: "1.5px solid transparent",
              }}
            >
              <Tag size={11} aria-hidden="true" style={{ marginRight: 4 }} />
              All
            </Link>
            {allTags.map((t) => {
              const isActive = tagFilter === t;
              const href = q
                ? `/help?q=${encodeURIComponent(q)}&tag=${encodeURIComponent(t)}`
                : `/help?tag=${encodeURIComponent(t)}`;
              return (
                <Link
                  key={t}
                  href={isActive ? (q ? `/help?q=${encodeURIComponent(q)}` : "/help") : href}
                  style={{
                    padding: "5px 14px", borderRadius: 999, fontSize: ".78rem", fontWeight: 700,
                    textDecoration: "none",
                    background: isActive ? "#eef2ff" : "#f8fafc",
                    color:      isActive ? "#4338ca" : "#475569",
                    border: `1.5px solid ${isActive ? "#a5b4fc" : "transparent"}`,
                  }}
                >
                  {t}
                </Link>
              );
            })}
          </div>
        )}

        {/* Result count */}
        {(q || tag) && (
          <p style={{ margin: "0 0 20px", fontSize: ".84rem", color: "#64748b" }} role="status">
            {filtered.length === 0
              ? "No guides found"
              : `${filtered.length} guide${filtered.length !== 1 ? "s" : ""} found`}
            {q && <> for &ldquo;<strong>{q}</strong>&rdquo;</>}
            {tag && <> tagged &ldquo;<strong>{tag}</strong>&rdquo;</>}
          </p>
        )}

        {/* Guide grid */}
        {filtered.length === 0 ? (
          <div className="catalog-empty">
            <BookOpen aria-hidden="true" />
            <h2>{allGuides.length === 0 ? "No guides published yet" : "No guides match your search"}</h2>
            <p>
              {allGuides.length === 0
                ? "Published PDF guides will appear here after an administrator reviews them."
                : <>Try a different keyword or <a href="/help">clear the filters</a>.</>
              }
            </p>
          </div>
        ) : (
          <div
            className="catalog-grid pdf-catalog-grid"
            style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(300px, 1fr))", gap: 16 }}
          >
            {filtered.map((guide, i) => (
              <GuideCard key={guide.id} guide={guide} index={i} />
            ))}
          </div>
        )}
      </main>
    </>
  );
}
