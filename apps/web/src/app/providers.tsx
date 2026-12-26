"use client";

import { TooltipProvider } from "@/components/ui/tooltip";
import { Toaster } from "@/components/ui/sonner";
import { AuthProvider } from "@/lib/auth";
import { ErrorReporter } from "@/components/app/error-reporter";

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <AuthProvider>
      <ErrorReporter />
      <TooltipProvider delayDuration={250}>
        {children}
        <Toaster position="bottom-right" theme="dark" richColors closeButton />
      </TooltipProvider>
    </AuthProvider>
  );
}
