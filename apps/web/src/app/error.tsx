"use client";

import { useEffect } from "react";
import Link from "next/link";
import { RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { reportClientError } from "@/lib/report-error";

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => reportClientError(error, "boundary"), [error]);
  return (
    <main className="grid min-h-dvh place-items-center px-6">
      <div className="max-w-sm text-center">
        <p className="font-mono text-xs uppercase tracking-widest text-muted-foreground">Something broke</p>
        <h1 className="mt-3 text-2xl font-semibold tracking-tight">This page hit an unexpected error</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Your code is safe: every edit is saved on the server as you type. Try again, or head back to your rooms.
        </p>
        <div className="mt-6 flex justify-center gap-2">
          <Button onClick={reset}><RotateCcw /> Try again</Button>
          <Button variant="outline" asChild><Link href="/dashboard">Your rooms</Link></Button>
        </div>
      </div>
    </main>
  );
}
