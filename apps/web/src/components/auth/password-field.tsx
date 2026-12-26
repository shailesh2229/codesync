"use client";

import { useId, useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function PasswordField({ label, error, hint, ...props }: React.ComponentProps<typeof Input> & { label: string; error?: string; hint?: string }) {
  const id = useId();
  const [show, setShow] = useState(false);
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id} className="text-[13px] text-foreground/90">{label}</Label>
      <div className="relative">
        <Input id={id} type={show ? "text" : "password"} aria-invalid={Boolean(error)} aria-describedby={error ? `${id}-err` : hint ? `${id}-hint` : undefined} className="h-10 bg-surface-2 pr-10" {...props} />
        <button type="button" onClick={() => setShow((s) => !s)} className="absolute inset-y-0 right-0 flex w-10 items-center justify-center rounded-r-md text-muted-foreground hover:text-foreground" aria-label={show ? "Hide password" : "Show password"}>
          {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
        </button>
      </div>
      {error ? <p id={`${id}-err`} role="alert" className="text-[12.5px] text-destructive">{error}</p> : hint ? <p id={`${id}-hint`} className="text-[12.5px] text-muted-foreground">{hint}</p> : null}
    </div>
  );
}
