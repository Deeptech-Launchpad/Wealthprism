import { useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { acceptInvite } from "../lib/api";
/** Where invitation links land: /invite (family members) and /accept-invite (outside viewers), with ?email=...&token=... */
export function InviteAccept({ viewer = false }: { viewer?: boolean }) {
  const [params] = useSearchParams();
  const email = params.get("email") ?? ""; const token = params.get("token") ?? "";
  const [pw, setPw] = useState(""); const [confirm, setConfirm] = useState(""); const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  const nav = useNavigate();
  if (!email || !token) return (
    <div className="login"><div className="card">
      <div className="brand" style={{ color: "var(--navy)" }}><div className="brand-mark" />Family Office</div>
      <div className="err">This invitation link is missing its email or token — copy the full link from the invitation e-mail.</div>
    </div></div>
  );
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setErr("");
    if (pw.length < 10) return setErr("Password must be at least 10 characters.");
    if (pw !== confirm) return setErr("Passwords do not match.");
    setBusy(true);
    try { const s: any = await acceptInvite(email, token, pw, viewer); nav(s.mfa_required ? "/login" : "/"); }
    catch (x: any) { setErr(x.message); } finally { setBusy(false); }
  };
  return (
    <div className="login"><form className="card" onSubmit={submit}>
      <div className="brand" style={{ color: "var(--navy)" }}><div className="brand-mark" />Family Office</div>
      <div className="small mute">You've been invited as <b>{email}</b>. Set a password to accept and sign in. If this e-mail already has an account, enter its current password.</div>
      <input value={pw} onChange={(e) => setPw(e.target.value)} type="password" placeholder="Password (min. 10 characters)" />
      <input value={confirm} onChange={(e) => setConfirm(e.target.value)} type="password" placeholder="Confirm password" />
      {err && <div className="err">{err}</div>}
      <button className="btn btn-p" type="submit" disabled={busy}>{busy ? "Setting up…" : "Accept invitation"}</button>
    </form></div>
  );
}
