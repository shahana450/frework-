import SystemCard from "@/components/system/SystemCard";

export default function NotFound() {
  return <SystemCard code="404" title="Page not found" message="This page doesn't exist or has moved. Head back to your dashboard." home="/dashboard" />;
}
