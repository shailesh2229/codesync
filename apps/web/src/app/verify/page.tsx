"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { CheckCircle2, XCircle } from "lucide-react";
import { AuthShell } from "@/components/auth/auth-shell";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/app/spinner";
import { api, ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth";

export default function VerifyPage() {
  const { refresh } = useAuth();
  const [state, setState] = useState<"working" | "done" | "error">("working");
  const [message, setMessage] = useState("");
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    // The token is in the fragment so it never reaches server logs; drop it from history once read.
    const token = window.location.hash.replace(/^#/, "");
    window.history.replaceState(null, "", "/verify");
    if (!token) {
      setState("error");
      setMessage("This page needs the link from the confirmation email.");
      return;
    }
    api("/auth/verify", { method: "POST", body: { token } }).then(
      () => { setState("done"); void refresh(); },
      (e: ApiError) => { setState("error"); setMessage(e.message); },
    );
  }, [refresh]);

  return (
    <AuthShell title="Confirm your email" subtitle="Confirmed accounts can invite people and recover their password.">
      {state === "working" ? (
        <div className="grid place-items-center py-8"><Spinner className="size-6 text-brand" label="Confirming" /></div>
      ) : state === "done" ? (
        <div className="grid gap-4">
          <div className="flex gap-3 rounded-xl border border-success/25 bg-success/10 p-4 text-sm">
            <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-success" />
            <p>Your email address is confirmed.</p>
          </div>
          <Button asChild className="h-10"><Link href="/dashboard">Go to your rooms</Link></Button>
        </div>
      ) : (
        <div className="grid gap-4">
          <div className="flex gap-3 rounded-xl border border-destructive/30 bg-destructive/10 p-4 text-sm">
            <XCircle className="mt-0.5 size-5 shrink-0 text-destructive" />
            <p>{message}</p>
          </div>
          <Button asChild variant="secondary" className="h-10"><Link href="/dashboard">Go to your rooms</Link></Button>
        </div>
      )}
    </AuthShell>
  );
}
