"use client";
// Sign in or sign up with WhatsApp: the person sends JOIN to FreBook, which replies with a one-tap link.
// A message from the number proves it, so no code (and no Meta message template) is needed.
// A new number gets an account created for it; a number already linked signs in to its account.
const WA_JOIN = "https://wa.me/918590874681?text=JOIN";

const WaIcon = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm0 18.2c-1.5 0-3-.4-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2Zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.2-.4.7-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5c-.2 0-.4.1-.6.3-.2.2-.8.8-.8 2s.8 2.3.9 2.5c.1.2 1.6 2.5 4 3.5 1.5.6 2.1.7 2.8.6.5-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.2-1.2-.1-.1-.2-.2-.4-.3Z" /></svg>
);

export default function WhatsAppSignIn({ label = "Continue with WhatsApp" }: { label?: string }) {
  return (
    <div className="mb-5">
      <a href={WA_JOIN} target="_blank" rel="noopener noreferrer"
        className="w-full flex items-center justify-center gap-3 py-3.5 rounded-2xl font-semibold text-[#0B1120] no-underline transition-all hover:brightness-105"
        style={{ background: "#25D366" }}>
        <WaIcon /><span>{label}</span>
      </a>
      <p className="text-[11px] text-white/40 text-center mt-2 leading-relaxed">
        Opens WhatsApp with <b className="text-white/60">JOIN</b> typed. Send it and FreBook replies with a link that opens your account. No password needed.
      </p>
    </div>
  );
}
