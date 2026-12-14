"use client";
// Sign in or sign up with a WhatsApp number: FreBook sends a 6-digit code on WhatsApp, typed here.
// A number already linked to FreWork signs in to that account; a new number creates an account.
import { useState } from "react";
import { useRouter } from "next/navigation";

export default function WhatsAppSignIn({ label = "Continue with WhatsApp" }: { label?: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [ticket, setTicket] = useState("");
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  // An Indian 10-digit number gets +91; anything longer is taken as already having its country code
  const full = () => { const d = phone.replace(/\D/g, "").replace(/^0+/, ""); return d.length === 10 ? "91" + d : d; };
  const call = async (body: Record<string, string>) => {
    setBusy(true); setMsg(null);
    try {
      const r = await fetch("/api/auth/whatsapp-otp", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const d = await r.json().catch(() => ({}));
      return { ok: r.ok, d };
    } catch { return { ok: false, d: { error: "No connection. Check your internet and try again." } }; }
    finally { setBusy(false); }
  };
  const send = async () => {
    const { ok, d } = await call({ action: "send", phone: full() });
    if (!ok || !d.sent) { setMsg({ ok: false, text: d.error ?? d.note ?? "Couldn't send the code." }); return; }
    setTicket(d.ticket ?? ""); setSent(true); setCode("");
    setMsg({ ok: true, text: `Code sent on WhatsApp to +${full()}. It works for 10 minutes.` });
  };
  const verify = async () => {
    const { ok, d } = await call({ action: "verify", phone: full(), code, ticket });
    if (!ok || !d.token) { setMsg({ ok: false, text: d.error ?? "That code didn't work." }); return; }
    router.push(`/auth/wa?t=${encodeURIComponent(d.token)}`);
  };
  const reset = () => { setOpen(false); setSent(false); setCode(""); setTicket(""); setMsg(null); };
  const field = "w-full border border-white/10 rounded-2xl px-4 py-3 bg-white/[0.04] text-white outline-none focus:border-[#25D366]/60 text-sm transition-all placeholder:text-white/25";
  const green = "flex-1 h-11 rounded-2xl font-semibold text-[#0B1120] disabled:opacity-50";

  if (!open) return (
    <button type="button" onClick={() => setOpen(true)}
      className="w-full flex items-center justify-center gap-3 py-3.5 border border-white/12 rounded-2xl hover:border-[#25D366]/50 hover:bg-white/[0.04] transition-all font-medium text-white/80 hover:text-white mb-5">
      <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><path fill="#25D366" d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm0 18.2c-1.5 0-3-.4-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2Zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.2-.4.7-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5c-.2 0-.4.1-.6.3-.2.2-.8.8-.8 2s.8 2.3.9 2.5c.1.2 1.6 2.5 4 3.5 1.5.6 2.1.7 2.8.6.5-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.2-1.2-.1-.1-.2-.2-.4-.3Z" /></svg>
      <span>{label}</span>
    </button>
  );
  return (
    <form onSubmit={e => { e.preventDefault(); if (sent) { if (code.length === 6) void verify(); } else if (full().length >= 11) void send(); }}
      className="border border-white/12 rounded-2xl p-4 mb-5 space-y-3">
      {!sent && <>
        <a href="https://wa.me/918590874681?text=JOIN" target="_blank" rel="noopener noreferrer"
          className="flex items-center justify-center gap-2 w-full h-12 rounded-2xl font-semibold text-[#0B1120] no-underline" style={{ background: "#25D366" }}>
          Open WhatsApp and send JOIN
        </a>
        <p className="text-xs text-white/55 leading-relaxed">FreBook replies with a one-tap link that opens your account: a new one is created for your number, with no email or password. Already have an account linked to this number? The same link signs you in.</p>
        <div className="flex items-center gap-3 text-[11px] text-white/35"><span className="flex-1 border-t border-white/10" />or get a code here<span className="flex-1 border-t border-white/10" /></div>
      </>}
      {sent && <p className="text-sm text-white/70">Type the 6-digit code FreBook sent you on WhatsApp.</p>}
      <div className="flex gap-2">
        <span className="h-[46px] px-3 rounded-2xl border border-white/10 bg-white/[0.04] text-white/60 text-sm grid place-items-center">+91</span>
        <input value={phone} onChange={e => setPhone(e.target.value)} inputMode="tel" autoComplete="tel-national" placeholder="98765 43210" aria-label="WhatsApp number" className={field} disabled={sent} autoFocus={!sent} />
      </div>
      {sent && <input value={code} onChange={e => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))} inputMode="numeric" autoComplete="one-time-code" placeholder="6-digit code" aria-label="Code from WhatsApp" className={field + " tracking-[0.3em]"} autoFocus />}
      {msg && <p className={"text-xs leading-relaxed " + (msg.ok ? "text-emerald-400" : "text-amber-300")}>{msg.text}</p>}
      <div className="flex gap-2">
        {!sent
          ? <button type="submit" disabled={busy || full().length < 11} className="flex-1 h-11 rounded-2xl font-semibold border border-[#25D366]/60 text-[#25D366] disabled:opacity-50">{busy ? "Sending…" : "Send code"}</button>
          : <button type="submit" disabled={busy || code.length !== 6} className={green} style={{ background: "#25D366" }}>{busy ? "Checking…" : "Continue"}</button>}
        <button type="button" onClick={reset} className="px-4 h-11 rounded-2xl border border-white/12 text-white/60 text-sm">Cancel</button>
      </div>
      {sent && <div className="flex justify-between text-xs text-white/45">
        <button type="button" onClick={() => { setSent(false); setCode(""); setMsg(null); }} className="hover:text-white/80">Change number</button>
        <button type="button" onClick={send} disabled={busy} className="hover:text-white/80">Resend code</button>
      </div>}
    </form>
  );
}
