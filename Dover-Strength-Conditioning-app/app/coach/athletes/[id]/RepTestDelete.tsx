"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

// Coach: delete a pull-up rep test entered by mistake (then enter the right number with Log a test max).
export default function RepTestDelete({ id, label }: { id: string; label: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  async function del() {
    if (!confirm(`Delete the pull-up rep test (${label})?`)) return;
    setBusy(true);
    setErr(null);
    try {
      const res = await fetch(`/api/rep-tests/${id}`, { method: "DELETE" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) setErr(data.error ?? "Couldn't delete.");
      else router.refresh();
    } finally {
      setBusy(false);
    }
  }
  return (
    <span className="inline-flex items-center gap-2">
      <button type="button" onClick={del} disabled={busy} className="text-xs text-danger font-semibold disabled:opacity-50">
        Delete
      </button>
      {err && <span className="text-xs text-danger">{err}</span>}
    </span>
  );
}
