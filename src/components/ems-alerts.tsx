"use client";
import Link from "next/link";
import { useState, useEffect } from "react";
import { Bell } from "lucide-react";
export function EmsAlerts() {
  const [alert, setAlert] = useState<{
    total: number;
    first?: { title: string; detail: string };
  }>();
  useEffect(() => {
    const ctrl = new AbortController();
    let loading = false;
    async function refresh() {
      if (loading || document.hidden) return;
      loading = true;
      try {
        const response = await fetch("/api/tracking", {
          cache: "no-store",
          signal: ctrl.signal,
        });
        const result = response.ok ? await response.json() : undefined;
        if (!ctrl.signal.aborted) setAlert(result);
      } catch {
        if (!ctrl.signal.aborted) setAlert(undefined);
      } finally {
        loading = false;
      }
    }
    void refresh();
    const timer = setInterval(refresh, 300000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      ctrl.abort();
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);
  return alert?.first ? (
    <div role="status" className="mq-note mb-4">
      <Link href="/tracking">
        <b className="inline-flex items-center gap-2">
          <Bell size={16} /> EMS · {alert.total} รายการ
        </b>
        <div>
          {alert.first.title} · {alert.first.detail}
        </div>
        <span className="underline">ดูการแจ้งเตือนทั้งหมด</span>
      </Link>
    </div>
  ) : null;
}
