"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Link2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

/** Accepts a full invite link or a bare token and moves to the join screen. */
export function JoinByLink() {
  const router = useRouter();
  const [value, setValue] = useState("");
  const [error, setError] = useState<string>();

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const raw = value.trim();
    let token = raw;
    try {
      const url = new URL(raw);
      token = url.hash.replace(/^#/, "") || url.searchParams.get("token") || "";
      const room = url.pathname.match(/^\/room\/([\w-]+)/);
      if (room && !token) return router.push(url.pathname);
    } catch {
      /* bare token */
    }
    if (token.length < 20) return setError("Paste the full invite link you received.");
    router.push(`/join#${token}`);
  };

  return (
    <form onSubmit={submit} className="flex w-full max-w-md flex-col gap-1.5">
      <div className="flex gap-2">
        <div className="relative flex-1">
          <Link2 className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input aria-label="Invite link" placeholder="Paste an invite link" className="h-9 bg-surface-2 pl-9" value={value} onChange={(e) => { setValue(e.target.value); setError(undefined); }} aria-invalid={Boolean(error)} />
        </div>
        <Button type="submit" variant="secondary" disabled={!value.trim()}>Join</Button>
      </div>
      {error && <p className="text-xs text-destructive" role="alert">{error}</p>}
    </form>
  );
}
