"use client";

import { useId } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

export function Field({
  label, error, hint, className, ...props
}: React.ComponentProps<typeof Input> & { label: string; error?: string; hint?: React.ReactNode }) {
  const id = useId();
  const describedBy = error ? `${id}-err` : hint ? `${id}-hint` : undefined;
  return (
    <div className={cn("grid gap-1.5", className)}>
      <Label htmlFor={id} className="text-[13px] text-foreground/90">{label}</Label>
      <Input id={id} aria-invalid={Boolean(error)} aria-describedby={describedBy} className="h-10 bg-surface-2" {...props} />
      {error ? (
        <p id={`${id}-err`} className="text-[12.5px] text-destructive" role="alert">{error}</p>
      ) : hint ? (
        <p id={`${id}-hint`} className="text-[12.5px] text-muted-foreground">{hint}</p>
      ) : null}
    </div>
  );
}
