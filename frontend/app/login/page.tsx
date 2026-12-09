"use client";

import Link from "next/link";
import { motion } from "motion/react";
import { AlertTriangle, Loader2, ShieldCheck } from "lucide-react";
import FingerprintJS from "@fingerprintjs/fingerprintjs";
import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { GoogleSignIn } from "@/components/google-sign-in";
import { SiteHeader } from "@/components/site-header";
import { TwoFactorEnroll } from "@/components/two-factor-enroll";
import { authPostRaw, SuspensionError } from "@/lib/auth";
import { staggerContainer, staggerItem, slideRight } from "@/lib/animations";

// ── Suspension notice card ────────────────────────────────────────────────────

function SuspensionNotice({ reason }: { reason: string }) {
  return (
    <motion.div
      role="alert"
      initial={{ opacity: 0, y: -8 }}
      animate={{ opacity: 1, y: 0 }}
      style={{
        background: "#fef2f2",
        border: "1.5px solid #fca5a5",
        borderRadius: 12,
        padding: "16px 18px",
        display: "flex",
        gap: 12,
        alignItems: "flex-start",
        marginBottom: 4,
      }}
    >
      <AlertTriangle
        aria-hidden="true"
        style={{ color: "#dc2626", flexShrink: 0, width: 20, height: 20, marginTop: 2 }}
      />
      <div>
        <strong style={{ display: "block", color: "#991b1b", fontSize: ".95rem", marginBottom: 6 }}>
          Account suspended
        </strong>
        {reason ? (
          <p style={{ margin: "0 0 6px", color: "#7f1d1d", fontSize: ".88rem", lineHeight: 1.55 }}>
            {reason}
          </p>
        ) : (
          <p style={{ margin: "0 0 6px", color: "#7f1d1d", fontSize: ".88rem", lineHeight: 1.55 }}>
            Your account has been suspended by an administrator.
          </p>
        )}
        <p style={{ margin: 0, color: "#991b1b", fontSize: ".83rem", lineHeight: 1.5 }}>
          Please visit the <strong>IIC IT &amp; NOC department in person</strong> during office
          hours to have your account reviewed and reinstated.
        </p>
      </div>
    </motion.div>
  );
}

// ── OTP screen ────────────────────────────────────────────────────────────────

function OtpScreen({
  error, pending, onSubmit, onBack,
}: {
  error: string;
  pending: boolean;
  onSubmit: (otp: string) => void;
  onBack: () => void;
}) {
  const [otp, setOtp]         = useState("");
  const [useBackup, setUseBackup] = useState(false);
  const [backupCode, setBackupCode] = useState("");

  return (
    <motion.section
      className="auth-card"
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.25 }}
    >
      <p className="eyebrow">Two-factor authentication</p>
      <h1>Enter your verification code</h1>
      <p>Open your authenticator app and enter the 6-digit code for your IIC account.</p>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (useBackup) {
            if (backupCode.trim()) onSubmit(backupCode.trim());
          } else if (otp.length === 6) {
            onSubmit(otp);
          }
        }}
        className="auth-form"
      >
        {!useBackup ? (
          <label>
            Authenticator code
            <input
              inputMode="numeric" pattern="[0-9]*" maxLength={6} minLength={6}
              value={otp}
              onChange={(e) => setOtp(e.target.value.replace(/\D/g, ""))}
              placeholder="••••••"
              autoComplete="one-time-code"
              autoFocus
              style={{ letterSpacing: "0.35em", textAlign: "center", fontSize: "1.15rem" }}
            />
          </label>
        ) : (
          <label>
            Backup code
            <input
              value={backupCode}
              onChange={(e) => setBackupCode(e.target.value)}
              placeholder="Enter one of your 8 backup codes"
              autoComplete="off"
              autoFocus
              style={{ fontFamily: "monospace" }}
            />
          </label>
        )}

        <button className="primary-button" type="submit" disabled={pending}
          style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 8 }}>
          {pending
            ? <><Loader2 size={15} className="spin" aria-hidden="true" /> Verifying…</>
            : <><ShieldCheck size={15} aria-hidden="true" /> Verify and sign in</>}
        </button>

        {error && <p className="auth-error" role="alert">{error}</p>}

        <button
          type="button"
          onClick={() => setUseBackup((v) => !v)}
          style={{
            border: 0, background: "transparent", cursor: "pointer", padding: 0,
            color: "var(--brand)", fontWeight: 700, fontSize: ".82rem",
          }}
        >
          {useBackup ? "Use the authenticator code instead" : "Lost your authenticator? Use a backup code"}
        </button>
      </form>

      <p style={{ margin: "14px 0 0", fontSize: ".82rem", textAlign: "center" }}>
        <button
          type="button"
          onClick={onBack}
          style={{
            border: 0, background: "transparent", cursor: "pointer", padding: 0,
            color: "var(--muted)", textDecoration: "underline", fontSize: "inherit",
          }}
        >
          Back to sign in
        </button>
      </p>

      {/* The device fingerprint is re-sent by the parent with the
          verification request — keeps the device recognised. */}
    </motion.section>
  );
}

// ── Page ──────────────────────────────────────────────────────────────────────

type Stage = "password" | "otp" | "enroll";

export default function LoginPage() {
  const [error, setError]                     = useState("");
  const [suspensionReason, setSuspensionReason] = useState<string | null>(null);
  const [pending, setPending]                 = useState(false);
  const [stage, setStage]                     = useState<Stage>("password");
  const [pendingToken, setPendingToken]       = useState("");

  // Browser fingerprint (FingerprintJS open-source agent) — sent with the
  // login and OTP requests so the backend can recognise known devices.
  const fingerprintRef = useRef<string | null>(null);

  const finish = useCallback(() => { window.location.assign("/"); }, []);

  useEffect(() => {
    let cancelled = false;
    FingerprintJS.load()
      .then((agent) => agent.get())
      .then((result) => { if (!cancelled) fingerprintRef.current = result.visitorId; })
      .catch(() => { /* fingerprinting is best-effort; login still works */ });
    return () => { cancelled = true; };
  }, []);

  // ── Step 1: password ────────────────────────────────────────────────────
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError("");
    setSuspensionReason(null);
    const values = new FormData(event.currentTarget);
    try {
      const { response, data } = await authPostRaw("login", {
        identifier: values.get("identifier"),
        password:   values.get("password"),
        device_fingerprint: fingerprintRef.current ?? "",
      });

      if (response.ok && data.id) {
        finish();
        return;
      }

      if (response.status === 202 && data.code === "2fa_required") {
        setPendingToken(data.pending_token ?? "");
        setStage("otp");
        return;
      }

      if (response.status === 403 && data.code === "2fa_enrollment_required") {
        // The session exists server-side — the enrollment wizard calls
        // authenticated endpoints.
        setStage("enroll");
        return;
      }

      if (response.status === 403 && data.code === "account_suspended") {
        setSuspensionReason(data.suspension_reason ?? "");
        return;
      }

      const fieldMessage = Object.values(data).flat().find((v) => typeof v === "string");
      setError(typeof data.detail === "string" && data.detail
        ? data.detail
        : String(fieldMessage ?? "Sign-in failed."));
    } catch (reason) {
      if (reason instanceof SuspensionError) {
        setSuspensionReason(reason.suspensionReason);
      } else {
        setError(reason instanceof Error ? reason.message : "Sign-in failed.");
      }
    } finally {
      setPending(false);
    }
  }

  // ── Step 2: OTP / backup code ────────────────────────────────────────────
  async function verifyOtp(code: string) {
    setPending(true);
    setError("");
    try {
      const { response, data } = await authPostRaw("verify-2fa", {
        pending_token: pendingToken,
        ...(code.length === 6 && /^\d{6}$/.test(code)
          ? { otp: code }
          : { backup_code: code }),
        device_fingerprint: fingerprintRef.current ?? "",
      });

      if (response.ok && data.id) {
        finish();
        return;
      }

      if (response.status === 403 && data.code === "2fa_locked_out") {
        setError("Too many incorrect codes. Please sign in again with your password.");
        setTimeout(() => {
          setStage("password"); setError(""); setPendingToken("");
        }, 2500);
        return;
      }

      setError(typeof data.detail === "string" && data.detail
        ? data.detail : "Verification failed. Please try again.");
    } catch {
      setError("A network error occurred. Please try again.");
    } finally {
      setPending(false);
    }
  }

  function backToPassword() {
    setStage("password");
    setError("");
    setPendingToken("");
  }

  // ── Render ───────────────────────────────────────────────────────────────
  return (
    <>
      <SiteHeader />

      {stage === "enroll" ? (
        <motion.main
          className="auth-page shell"
          variants={staggerContainer}
          initial="hidden"
          animate="show"
        >
          <motion.section className="auth-card" variants={staggerItem}>
            <p className="eyebrow">IIC account</p>
            <h1>Two-factor setup required</h1>
            <p>
              Staff accounts must be protected by two-factor authentication.
              Complete the setup below to finish signing in.
            </p>
            <TwoFactorEnroll onDone={finish} />
          </motion.section>

          <motion.aside className="auth-aside" variants={slideRight}>
            <span className="panel-kicker">Domain protected</span>
            <h2>Only verified college accounts belong here.</h2>
            <p>
              Registration and Google sign-in are restricted to{" "}
              <strong>@iic.edu.np</strong> by the server.
            </p>
          </motion.aside>
        </motion.main>
      ) : stage === "otp" ? (
        <motion.main
          className="auth-page shell"
          initial="hidden"
          animate="show"
        >
          <OtpScreen
            error={error}
            pending={pending}
            onSubmit={verifyOtp}
            onBack={backToPassword}
          />
        </motion.main>
      ) : (
        <motion.main
          className="auth-page shell"
          variants={staggerContainer}
          initial="hidden"
          animate="show"
        >
          <motion.section className="auth-card" variants={staggerItem}>
            <p className="eyebrow">IIC account</p>
            <h1>Sign in to the helpdesk</h1>
            <p>Use your username, college email, or approved IIC Google account.</p>

            {/* Suspension notice — replaces the normal form error */}
            {suspensionReason !== null && (
              <SuspensionNotice reason={suspensionReason} />
            )}

            <form onSubmit={submit} className="auth-form">
              <label>
                Username or college email
                <input name="identifier" autoComplete="username" required />
              </label>
              <label>
                Password
                <input name="password" type="password" autoComplete="current-password" required />
              </label>
              <div style={{ display: "flex", justifyContent: "flex-end", marginTop: -4, marginBottom: 4 }}>
                <Link href="/forgot-password" style={{ fontSize: ".82rem", color: "var(--brand)", fontWeight: 700 }}>
                  Forgot password?
                </Link>
              </div>
              <button className="primary-button" type="submit" disabled={pending}>
                {pending ? "Signing in…" : "Sign in"}
              </button>
              {error && <p className="auth-error" role="alert">{error}</p>}
            </form>
            <div className="auth-divider"><span>or</span></div>
            <GoogleSignIn onSuccess={finish} />
            <p className="auth-switch">
              New to the helpdesk? <Link href="/register">Create an IIC account</Link>
            </p>
          </motion.section>

          <motion.aside className="auth-aside" variants={slideRight}>
            <span className="panel-kicker">Domain protected</span>
            <h2>Only verified college accounts belong here.</h2>
            <p>
              Registration and Google sign-in are restricted to{" "}
              <strong>@iic.edu.np</strong> by the server.
            </p>
          </motion.aside>
        </motion.main>
      )}
    </>
  );
}
