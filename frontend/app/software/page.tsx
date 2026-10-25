import type { Metadata } from "next";
import React from "react";
import { BookOpen, ExternalLink, Globe, MonitorSmartphone, Search, Smartphone, Terminal } from "lucide-react";
import Link from "next/link";
import { SiteHeader } from "@/components/site-header";
import { SoftwareDownloadButton } from "@/components/software-download-button";
import type { Software } from "@/lib/admin-api";

export const metadata: Metadata = {
  title: "Software Catalogue",
  description:
    "Installation resources and approved software for IIC students and staff — download links, setup guides, and licence notes.",
  openGraph: {
    title:       "Software Catalogue · IIC IT & NOC Helpdesk",
    description: "Approved software and installation resources for Itahari International College.",
    url:         "/software",
  },
  alternates: { canonical: "/software" },
};

// ── Constants ─────────────────────────────────────────────────────────────────

const AUDIENCE_LABELS: Record<string, string> = {
  public:  "Everyone",
  all:     "Students & staff",
  student: "Students",
  staff:   "Faculty & staff",
};

const PLATFORM_ICONS: Record<string, React.ReactNode> = {
  Windows: <MonitorSmartphone size={13} aria-hidden="true" />,
  macOS:   <MonitorSmartphone size={13} aria-hidden="true" />,
  Linux:   <Terminal          size={13} aria-hidden="true" />,
  Web:     <Globe             size={13} aria-hidden="true" />,
  Android: <Smartphone        size={13} aria-hidden="true" />,
  iOS:     <Smartphone        size={13} aria-hidden="true" />,
};

function formatBytes(bytes: number): string {
  if (!bytes) return "";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const i = Math.floor(Math.log(bytes) / Math.log(1024));
  return `${(bytes / Math.pow(1024, i)).toFixed(1)} ${units[i]}`;
}

// ── Server-side fetch ─────────────────────────────────────────────────────────
// Runs at request time so audience filtering reflects the caller's session.
// Uses DJANGO_INTERNAL_URL (server-to-server, no Next.js proxy hop).
// Falls back to empty array on error so the page always renders.

async function getSoftware(q: string): Promise<Software[]> {
  try {
    const base = process.env.DJANGO_INTERNAL_URL ?? "http://127.0.0.1:8000";
    const params = q.trim() ? `?q=${encodeURIComponent(q.trim())}` : "";
    const res = await fetch(`${base}/api/v1/software/${params}`, {
      cache: "no-store",
    });
    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
}

// ── All software for platform extraction (no query) ───────────────────────────

async function getAllSoftware(): Promise<Software[]> {
  try {
    const base = process.env.DJANGO_INTERNAL_URL ?? "http://127.0.0.1:8000";
    const res = await fetch(`${base}/api/v1/software/`, { cache: "no-store" });
    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
}

// ── Page ──────────────────────────────────────────────────────────────────────

export default async function SoftwarePage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; platform?: string }>;
}) {
  const { q = "", platform = "" } = await searchParams;

  // Fetch all items (for platform list) and filtered items in parallel
  const [allItems, filteredItems] = await Promise.all([
    getAllSoftware(),
    q.trim() ? getSoftware(q) : getAllSoftware(),
  ]);

  // Client-side platform filter (applied on top of server ?q= results)
  const platformFilter = platform.trim();
  const software = platformFilter
    ? filteredItems.filter((sw) => sw.platforms.includes(platformFilter))
    : filteredItems;

  // Unique platforms across all items for the filter strip
  const allPlatforms = Array.from(
    new Set(allItems.flatMap((sw) => sw.platforms))
  ).sort();

  return (
    <>
      <SiteHeader />
      <main className="catalog-page shell page-enter">

        {/* Header */}
        <header style={{ marginBottom: 32 }}>
          <p className="eyebrow">Approved resources</p>
          <h1>Software catalogue</h1>
          <p style={{ maxWidth: 560, color: "#475569" }}>
            Installation resources approved for IIC students and staff.
          </p>
        </header>

        {/* Search */}
        <form
          method="get"
          action="/software"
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
              placeholder="Search software…"
              aria-label="Search software catalogue"
              style={{
                width: "100%", padding: "10px 12px 10px 36px",
                border: "1px solid #dbe2ee", borderRadius: 10, fontSize: ".88rem",
                background: "#fff",
              }}
            />
            {platform && <input type="hidden" name="platform" value={platform} />}
          </div>
          <button type="submit" className="primary-button" style={{ flexShrink: 0, padding: "10px 18px" }}>
            Search
          </button>
          {(q || platform) && (
            <a
              href="/software"
              className="secondary-button"
              style={{ flexShrink: 0, padding: "10px 16px", textDecoration: "none" }}
            >
              Clear
            </a>
          )}
        </form>

        {/* Platform filter strip */}
        {allPlatforms.length > 0 && (
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 28 }}>
            <Link
              href={q ? `/software?q=${encodeURIComponent(q)}` : "/software"}
              style={{
                padding: "5px 14px", borderRadius: 999, fontSize: ".78rem", fontWeight: 700,
                textDecoration: "none",
                background: !platformFilter ? "#234395" : "#f1f5f9",
                color:      !platformFilter ? "#fff"    : "#475569",
              }}
            >
              All platforms
            </Link>
            {allPlatforms.map((p) => {
              const isActive = platformFilter === p;
              const href = q
                ? `/software?q=${encodeURIComponent(q)}&platform=${encodeURIComponent(p)}`
                : `/software?platform=${encodeURIComponent(p)}`;
              return (
                <Link
                  key={p}
                  href={isActive ? (q ? `/software?q=${encodeURIComponent(q)}` : "/software") : href}
                  style={{
                    padding: "5px 14px", borderRadius: 999, fontSize: ".78rem", fontWeight: 700,
                    textDecoration: "none",
                    background: isActive ? "#eef2ff" : "#f8fafc",
                    color:      isActive ? "#4338ca" : "#475569",
                    border: `1.5px solid ${isActive ? "#a5b4fc" : "transparent"}`,
                    display: "inline-flex", alignItems: "center", gap: 5,
                  }}
                >
                  {PLATFORM_ICONS[p] && (
                    <span aria-hidden="true">{PLATFORM_ICONS[p]}</span>
                  )}
                  {p}
                </Link>
              );
            })}
          </div>
        )}

        {/* Result count */}
        {(q || platform) && (
          <p style={{ margin: "0 0 20px", fontSize: ".84rem", color: "#64748b" }} role="status">
            {software.length === 0
              ? "No software found"
              : `${software.length} item${software.length !== 1 ? "s" : ""} found`}
            {q && <> for &ldquo;<strong>{q}</strong>&rdquo;</>}
            {platform && <> on <strong>{platform}</strong></>}
          </p>
        )}

        {/* Software list */}
        {software.length === 0 ? (
          <div className="catalog-empty">
            <MonitorSmartphone aria-hidden="true" />
            <h2>{allItems.length === 0 ? "No software published yet" : "No software matches your search"}</h2>
            <p>
              {allItems.length === 0
                ? "Active, approved resources will appear here."
                : <>Try a different keyword or <a href="/software">clear the filters</a>.</>
              }
            </p>
          </div>
        ) : (
          <div className="software-list">
            {software.map((item) => {
              const hasHostedFile  = Boolean(item.file_url);
              const hasExternalUrl = Boolean(item.download_url);
              const hasDownload    = hasHostedFile || hasExternalUrl;

              return (
                <article key={item.id}>
                  <span className="software-icon">
                    <MonitorSmartphone aria-hidden="true" />
                  </span>

                  <div style={{ flex: 1, minWidth: 0 }}>
                    {/* Title + version */}
                    <h2 style={{ display: "flex", alignItems: "baseline", gap: 8, flexWrap: "wrap" }}>
                      {item.name}
                      {item.version && (
                        <small style={{ fontSize: ".75em", fontWeight: 500, color: "#64748b" }}>
                          v{item.version}
                        </small>
                      )}
                    </h2>

                    <p style={{ margin: "4px 0 10px", color: "#475569", fontSize: ".88rem", lineHeight: 1.6 }}>
                      {item.description}
                    </p>

                    {/* Meta row */}
                    <div className="catalog-meta" style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
                      {/* Platforms with icons */}
                      {item.platforms.length > 0 && (
                        <span style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
                          {item.platforms.map((p) => (
                            <span
                              key={p}
                              title={p}
                              style={{
                                display: "inline-flex", alignItems: "center", gap: 4,
                                fontSize: ".76rem", color: "#475569",
                              }}
                            >
                              {PLATFORM_ICONS[p] ?? null}
                              {p}
                            </span>
                          ))}
                        </span>
                      )}

                      {/* Audience label (human-readable) */}
                      <span style={{
                        fontSize: ".72rem", fontWeight: 700, padding: "2px 8px",
                        borderRadius: 999, background: "#f1f5f9", color: "#475569",
                      }}>
                        {AUDIENCE_LABELS[item.audience] ?? item.audience}
                      </span>

                      {/* Hosted file size badge */}
                      {hasHostedFile && (item.file_size ?? 0) > 0 && (
                        <span style={{
                          fontSize: ".72rem", fontWeight: 800, padding: "2px 8px",
                          borderRadius: 999, background: "#dcfce7", color: "#166534",
                        }}>
                          {formatBytes(item.file_size ?? 0)} · Hosted
                        </span>
                      )}
                    </div>

                    {item.licence_notes && (
                      <p className="licence-note" style={{ marginTop: 8 }}>{item.licence_notes}</p>
                    )}

                    {/* Link to associated setup guide */}
                    {item.guide && item.guide_title && (
                      <Link
                        href={`/help`}
                        style={{
                          display: "inline-flex", alignItems: "center", gap: 5,
                          marginTop: 10, fontSize: ".8rem", fontWeight: 700,
                          color: "#234395", textDecoration: "none",
                        }}
                      >
                        <BookOpen size={13} aria-hidden="true" />
                        Setup guide: {item.guide_title}
                      </Link>
                    )}
                  </div>

                  {/* Download / link buttons — client component for fetch logic */}
                  <div style={{ display: "flex", flexDirection: "column", gap: 8, flexShrink: 0 }}>
                    {hasHostedFile && item.file_url && (
                      <SoftwareDownloadButton
                        url={item.file_url}
                        fileName={item.file_name ?? item.name}
                        fileSize={item.file_size ?? 0}
                        audience={item.audience}
                      />
                    )}

                    {hasExternalUrl && (
                      <a
                        className={hasHostedFile ? "secondary-button" : "primary-button"}
                        href={item.download_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        style={{ display: "inline-flex", alignItems: "center", gap: 7 }}
                      >
                        <ExternalLink size={15} aria-hidden="true" />
                        {hasHostedFile ? "Official site" : "Open download"}
                      </a>
                    )}

                    {!hasDownload && (
                      <span className="status-chip draft">Link pending</span>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </main>
    </>
  );
}
