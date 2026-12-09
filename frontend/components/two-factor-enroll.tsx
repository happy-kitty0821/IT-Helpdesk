"use client";

import { motion } from "motion/react";
import {
  CheckCircle2, Copy, Download, KeyRound, Loader2, ShieldCheck,
} from "lucide-react";
import QRCode from "qrcode";
import { FormEvent, useEffect, useRef, useState } from "react";
import { authPostRaw } from "@/lib/auth";

// ── Enrollment wizard ────────────────────────────────────────────────────────
//
// Self-contained TOTP enrollment used by BOTH the login page (staff forced
// into enrollment right after sign-in) and the profile Security tab.  The
// backend secret travels inside the otpauth:// provisioning URI; the QR is
// rendered entirely client-side.

type Step = "qr" | "confirm" | "codes";

export function TwoFactorEnroll({ onDone }: { onDone: () => void }) {
  const [step,     setStep]     = useState<Step>("qr");
  const [uri,      setUri]      = useState("");
  const [qrData,   setQrData]   = useState("");
  const [otp,      setOtp]      = useState("");
  const [codes,    setCodes]    = useState<string[]>([]);
  const [copied,   setCopied]   = useState(false);
  const [error,    setError]    = useState("");
  const [starting, setStarting] = useState(true);
  const [confirming, setConfirming] = useState(false);
  const confirmedRef = useRef(false);

  // ── Start enrollment: fetch the provisioning URI and render the QR ──────
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const { response, data } = await authPostRaw("2fa/begin", {});
        if (cancelled) return;
        if (!response.ok || !data.provisioning_uri) {
          throw new Error(typeof data.detail === "string"
            ? data.detail : "Could not start two-factor setup.");
        }
        const provisioningUri = data.provisioning_uri as string;
        setUri(provisioningUri);
        setQrData(await QRCode.toDataURL(provisioningUri, { width: 220, margin: 1 }));
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : "Could not start two-factor setup.");
      } finally {
        if (!cancelled) setStarting(false);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  // ── Confirm: exchange the 6-digit code for the one-time backup codes ────
  async function confirm(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (confirming) return;
    setConfirming(true); setError("");
    try {
      const { response, data } = await authPostRaw("2fa/confirm", { otp });
      if (!response.ok) {
        throw new Error(typeof data.detail === "string"
          ? data.detail : "That code is incorrect. Please try again.");
      }
      setCodes((data.backup_codes as string[]) ?? []);
      setStep("codes");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Confirmation failed.");
    } finally {
      setConfirming(false);
    }
  }

  // ── Backup-code helpers ──────────────────────────────────────────────────
  async function copyCodes() {
    try {
      await navigator.clipboard.writeText(codes.join("\n"));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch { /* clipboard unavailable — the download path still works */ }
  }

  function downloadCodes() {
    const blob = new Blob(
      [`IIC IT Helpdesk — 2FA backup codes\n\n${codes.join("\n")}\n\n` +
       "Each code can be used once if you lose access to your authenticator.\n" +
       "Store this file somewhere safe and delete it after use.\n"],
      { type: "text/plain" },
    );
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "iic-helpdesk-2fa-backup-codes.txt";
    a.click();
    URL.revokeObjectURL(url);
  }

  function finish() {
    if (confirmedRef.current) return;
    confirmedRef.current = true;
    onDone();
  }

  // ── Render ───────────────────────────────────────────────────────────────
  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3 }}
      style={{
        display: "flex", flexDirection: "column", gap: 18,
        padding: "20px 0 4px",
      }}
      role="form"
      aria-label="Two-factor enrollment"
    >
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        <span style={{
          background: "#eef2ff", borderRadius: 10, padding: 8,
          display: "grid", placeItems: "center", color: "var(--brand, #234395)",
        }}>
          <ShieldCheck size={20} aria-hidden="true" />
        </span>
        <div>
          <h2 style={{ margin: 0, fontSize: "1rem", fontWeight: 800 }}>
            Set up two-factor authentication
          </h2>
          <p style={{ margin: 0, fontSize: ".82rem", color: "var(--muted, #64748b)" }}>
            Secure your account with an authenticator app.
          </p>
        </div>
      </div>

      {error && <p className="auth-error" role="alert">{error}</p>}

      {step === "qr" && (starting ? (
        <div style={{ display: "flex", justifyContent: "center", paddingBlock: 32 }}>
          <Loader2 className="spin" size={26} style={{ color: "var(--brand)" }} aria-label="Loading setup" />
        </div>
      ) : qrData && (
        <>
          <p style={{ margin: 0, color: "var(--muted)", fontSize: ".88rem", lineHeight: 1.6 }}>
            Scan this QR code with <strong>Google Authenticator</strong>, <strong>Microsoft
            Authenticator</strong>, or any TOTP app. Then enter the 6-digit code it shows.
          </p>

          <div style={{ display: "flex", justifyContent: "center" }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={qrData}
              alt="Two-factor setup QR code — scan with your authenticator app"
              width={220} height={220}
              style={{ borderRadius: 12, border: "1.5px solid #e2e8f0", background: "#fff", padding: 10 }}
            />
          </div>

          <details style={{ fontSize: ".8rem", color: "var(--muted)" }}>
            <summary style={{ cursor: "pointer" }}>Can&apos;t scan the code?</summary>
            <p style={{ margin: "8px 0 0", wordBreak: "break-all", fontFamily: "monospace" }}>{uri}</p>
          </details>

          <form onSubmit={confirm} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <label style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: ".85rem", fontWeight: 700 }}>
              6-digit code from your app
              <input
                inputMode="numeric" pattern="[0-9]*" maxLength={6} minLength={6}
                value={otp}
                onChange={(e) => setOtp(e.target.value.replace(/\D/g, ""))}
                placeholder="••••••"
                autoComplete="one-time-code"
                autoFocus
                style={{
                  letterSpacing: "0.35em", textAlign: "center", fontSize: "1.15rem",
                  padding: "10px 12px", borderRadius: 9,
                  border: "1.5px solid #e2e8f0", width: "100%", boxSizing: "border-box",
                }}
              />
            </label>
            <button className="primary-button" type="submit" disabled={confirming || otp.length !== 6}
              style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 8 }}>
              {confirming
                ? <><Loader2 size={15} className="spin" aria-hidden="true" /> Verifying…</>
                : <><ShieldCheck size={15} aria-hidden="true" /> Confirm &amp; enable 2FA</>}
            </button>
          </form>
        </>
      ))}

      {step === "codes" && (
        <>
          <p style={{ margin: 0, color: "var(--muted)", fontSize: ".88rem", lineHeight: 1.6 }}>
            <strong>Two-factor authentication is now enabled.</strong> These 8 backup codes
            are shown <strong>only once</strong> — save them now. Each can be used a single
            time if you lose access to your authenticator.
          </p>

          <div style={{
            display: "grid", gridTemplateColumns: "repeat(2, 1fr)", gap: 8,
            background: "#f8fafc", border: "1.5px solid #e2e8f0", borderRadius: 12, padding: 14,
          }}>
            {codes.map((code) => (
              <code key={code} style={{
                fontFamily: "monospace", fontSize: ".95rem", fontWeight: 700,
                letterSpacing: "0.06em", textAlign: "center", padding: "6px 0",
                background: "#fff", borderRadius: 7, border: "1px solid #f1f5f9",
              }}>
                {code}
              </code>
            ))}
          </div>

          <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
            <button type="button" className="secondary-button" onClick={copyCodes}
              style={{ display: "flex", alignItems: "center", gap: 7, fontSize: ".85rem" }}>
              {copied
                ? <><CheckCircle2 size={14} aria-hidden="true" /> Copied</>
                : <><Copy size={14} aria-hidden="true" /> Copy all codes</>}
            </button>
            <button type="button" className="secondary-button" onClick={downloadCodes}
              style={{ display: "flex", alignItems: "center", gap: 7, fontSize: ".85rem" }}>
              <Download size={14} aria-hidden="true" /> Download .txt
            </button>
          </div>

          <button className="primary-button" type="button" onClick={finish}
            style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 8 }}>
            <KeyRound size={15} aria-hidden="true" /> I&apos;ve saved my codes — continue
          </button>
        </>
      )}
    </motion.div>
  );
}
