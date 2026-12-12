"use client";

import { useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * "Forgot password?" link + small inline form.
 * Sends Supabase's reset email. The link in the email brings the person back to
 * `redirectPath` on this site, where <PasswordRecoveryDialog /> asks for a new password.
 * Do NOT place it inside another <form> (it is built from a <div> on purpose).
 */
export function ForgotPassword({
  supabase,
  redirectPath = "/",
  initialEmail = "",
}: {
  supabase: SupabaseClient | null;
  redirectPath?: string;
  initialEmail?: string;
}) {
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  if (!supabase) return null;

  const send = async () => {
    const target = (email || initialEmail).trim();
    if (!target || !target.includes("@")) {
      setError("Please enter the email address of your account.");
      return;
    }
    if (busy) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const { error: err } = await supabase.auth.resetPasswordForEmail(target, {
        redirectTo: `${window.location.origin}${redirectPath}`,
      });
      if (err) setError(err.message);
      else
        setMessage(
          "If an account exists for that email, a reset link is on its way. Check your inbox and spam folder."
        );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={{ marginTop: ".75rem" }}>
      {!open ? (
        <button
          type="button"
          className="link"
          onClick={() => {
            setOpen(true);
            setEmail(initialEmail);
          }}
          style={{ fontSize: ".85rem", textDecoration: "underline", background: "none", border: 0, cursor: "pointer", padding: 0 }}
        >
          Forgot password?
        </button>
      ) : (
        <div style={{ display: "grid", gap: ".5rem", maxWidth: "420px" }}>
          <small>Enter your account email and we&rsquo;ll send you a link to set a new password.</small>
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                void send();
              }
            }}
            placeholder="you@example.com"
            style={{ padding: ".6rem .75rem", border: "1px solid var(--line)", borderRadius: ".35rem", background: "#fff" }}
          />
          {error && <small style={{ color: "var(--terra)" }}>{error}</small>}
          {message && <small style={{ color: "var(--green)" }}>✓ {message}</small>}
          <div style={{ display: "flex", gap: ".5rem", flexWrap: "wrap" }}>
            <button type="button" className="primary" onClick={() => void send()} disabled={busy}>
              {busy ? "Sending..." : "Send reset link"}
            </button>
            <button
              type="button"
              className="secondary"
              onClick={() => {
                setOpen(false);
                setError("");
                setMessage("");
              }}
            >
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

// Read the tokens from the reset-email link as soon as this file loads, before anything
// else can remove them from the address bar. They are used to sign the person in if the
// Supabase client did not already do it by itself.
let recoveryTokens: { access_token: string; refresh_token: string } | null = null;
if (typeof window !== "undefined") {
  try {
    const params = new URLSearchParams(window.location.hash.replace(/^#/, ""));
    const at = params.get("access_token");
    const rt = params.get("refresh_token");
    if (params.get("type") === "recovery" && at && rt) {
      recoveryTokens = { access_token: at, refresh_token: rt };
    }
  } catch {}
}

/** True when the page was opened from a Supabase "reset password" email link. */
export function isRecoveryLink() {
  return (
    recoveryTokens !== null ||
    (typeof window !== "undefined" && window.location.hash.includes("type=recovery"))
  );
}

/**
 * Pop-up where the person types a new password after clicking the link in the reset email.
 * Show it when Supabase fires the PASSWORD_RECOVERY event (or isRecoveryLink() is true).
 */
export function PasswordRecoveryDialog({
  supabase,
  onClose,
}: {
  supabase: SupabaseClient | null;
  onClose: () => void;
}) {
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);

  const submit = async () => {
    if (!supabase || busy) return;
    if (password.length < 6) {
      setError("Password must be at least 6 characters.");
      return;
    }
    if (password !== confirm) {
      setError("The two passwords don't match.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      // Make sure there is a signed-in session from the email link before changing the password.
      const { data: current } = await supabase.auth.getSession();
      if (!current.session && recoveryTokens) {
        const { error: sessionErr } = await supabase.auth.setSession(recoveryTokens);
        if (sessionErr) {
          setError("This reset link has expired or was already used. Please request a new one.");
          return;
        }
      }
      const { error: err } = await supabase.auth.updateUser({ password });
      if (err) {
        setError(
          /session missing/i.test(err.message)
            ? "This reset link has expired or was already used. Please request a new one."
            : err.message
        );
        return;
      }
      recoveryTokens = null;
      setDone(true);
      try {
        window.history.replaceState(null, "", window.location.pathname);
      } catch {}
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      role="presentation"
      style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.5)", display: "grid", placeItems: "center", zIndex: 2000, padding: "1rem" }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Set a new password"
        style={{ background: "#fff", borderRadius: ".5rem", padding: "1.5rem", width: "100%", maxWidth: "420px", display: "grid", gap: ".75rem" }}
      >
        <h3 style={{ margin: 0 }}>{done ? "Password updated" : "Set a new password"}</h3>
        {done ? (
          <>
            <p style={{ margin: 0 }}>Your password was changed and you&rsquo;re signed in.</p>
            <button type="button" className="primary" onClick={onClose}>
              Continue
            </button>
          </>
        ) : (
          <>
            <label style={{ display: "grid", gap: ".35rem" }}>
              New password
              <input
                type="password"
                autoFocus
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="At least 6 characters"
                style={{ padding: ".6rem .75rem", border: "1px solid var(--line)", borderRadius: ".35rem" }}
              />
            </label>
            <label style={{ display: "grid", gap: ".35rem" }}>
              Confirm new password
              <input
                type="password"
                minLength={6}
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    void submit();
                  }
                }}
                style={{ padding: ".6rem .75rem", border: "1px solid var(--line)", borderRadius: ".35rem" }}
              />
            </label>
            {error && <small style={{ color: "var(--terra)" }}>{error}</small>}
            <div style={{ display: "flex", gap: ".5rem", justifyContent: "flex-end" }}>
              <button type="button" className="secondary" onClick={onClose} disabled={busy}>
                Cancel
              </button>
              <button type="button" className="primary" onClick={() => void submit()} disabled={busy}>
                {busy ? "Saving..." : "Save new password"}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
