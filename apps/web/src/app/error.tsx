"use client";
import { useEffect } from "react";
import SystemCard from "@/components/system/SystemCard";

export default function AppError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => { console.error("page error", error); }, [error]);
  return <SystemCard title="Something went wrong" message="This page couldn't load. Try again, or go back to the dashboard." retry={reset} home="/dashboard" />;
}
