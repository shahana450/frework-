"use client";
// A page in FreBook failed: a friendly card instead of a blank screen. Retry re-renders the page.
import { useEffect } from "react";
import SystemCard from "@/components/system/SystemCard";

export default function FinanceError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => { console.error("finance page error", error); }, [error]);
  return <SystemCard title="Something went wrong" message="This page couldn't load. Your books are safe — nothing was changed. Try again, or go back to the dashboard." retry={reset} />;
}
