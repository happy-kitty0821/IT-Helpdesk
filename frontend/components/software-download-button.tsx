"use client";

import { Download, Loader2, Lock } from "lucide-react";
import { useState } from "react";
import { useRouter } from "next/navigation";

function formatBytes(bytes: number): string {
  if (!bytes) return "";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const i = Math.floor(Math.log(bytes) / Math.log(1024));
  return `${(bytes / Math.pow(1024, i)).toFixed(1)} ${units[i]}`;
}

export function SoftwareDownloadButton({
  url,
  fileName,
  fileSize,
  audience,
}: {
  url: string;
  fileName: string;
  fileSize: number;
  audience: string;
}) {
  const router = useRouter();
  const [state, setState]       = useState<"idle" | "loading" | "error">("idle");
  const [errorMsg, setErrorMsg] = useState("");

  async function handleDownload() {
    setState("loading");
    setErrorMsg("");
    try {
      const res = await fetch(url, {
        credentials: "include",
        headers: { Accept: "*/*" },
      });

      if (res.status === 401) {
        router.push(`/login?next=${encodeURIComponent(window.location.pathname)}`);
        return;
      }
      if (res.status === 403) {
        setErrorMsg("You don't have permission to download this file. Please sign in.");
        setState("error");
        return;
      }
      if (!res.ok) {
        setErrorMsg("Download failed. Please try again.");
        setState("error");
        return;
      }

      const blob      = await res.blob();
      const objectUrl = URL.createObjectURL(blob);
      const a         = document.createElement("a");
      a.href          = objectUrl;
      a.download      = fileName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(objectUrl), 5_000);
      setState("idle");
    } catch {
      setErrorMsg("A network error occurred. Please try again.");
      setState("error");
    }
  }

  const sizeLabel    = fileSize > 0 ? `(${formatBytes(fileSize)})` : "";
  const isRestricted = audience !== "public" && audience !== "all";

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <button
        onClick={handleDownload}
        disabled={state === "loading"}
        className="primary-button"
        style={{ display: "inline-flex", alignItems: "center", gap: 7 }}
        aria-label={`Download ${fileName}`}
      >
        {state === "loading" ? (
          <><Loader2 size={15} className="spin" aria-hidden="true" /> Preparing…</>
        ) : (
          <>
            <Download size={15} aria-hidden="true" />
            Download
            {sizeLabel && (
              <span style={{ opacity: 0.7, fontSize: ".78em" }}>{sizeLabel}</span>
            )}
            {isRestricted && (
              <Lock size={11} style={{ opacity: 0.45, marginLeft: 1 }} aria-hidden="true" />
            )}
          </>
        )}
      </button>

      {state === "error" && (
        <p
          role="alert"
          style={{
            margin: 0, fontSize: ".78rem", color: "#991b1b",
            display: "flex", alignItems: "center", gap: 5,
          }}
        >
          {errorMsg}
          <button
            onClick={() => setState("idle")}
            style={{
              border: "none", background: "none", cursor: "pointer",
              color: "#991b1b", padding: 0, fontWeight: 700, fontSize: ".78rem",
            }}
          >
            Dismiss
          </button>
        </p>
      )}
    </div>
  );
}
