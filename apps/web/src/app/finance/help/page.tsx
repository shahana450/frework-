// Help & FAQ inside FreBook (same answers as the public /help page), plus the switch for the floating helper
import HelpCenter from "@/components/help/HelpCenter";
import HelperToggle from "@/components/finance/HelperToggle";

export default function FinanceHelpPage() {
  return (
    <>
      <div style={{ maxWidth: 1180, margin: "20px auto 0", padding: "0 clamp(14px,3vw,28px)" }}><HelperToggle /></div>
      <HelpCenter inApp />
    </>
  );
}
