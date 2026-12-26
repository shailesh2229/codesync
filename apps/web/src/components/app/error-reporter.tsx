"use client";

import { useEffect } from "react";
import { reportClientError } from "@/lib/report-error";

/** Forwards uncaught errors and rejected promises to the API's error log. */
export function ErrorReporter() {
  useEffect(() => {
    const onError = (e: ErrorEvent) => {
      // Ignore noise from browser extensions and cross-origin scripts.
      if (!e.filename || e.filename.startsWith(location.origin)) reportClientError(e.error ?? e.message);
    };
    const onRejection = (e: PromiseRejectionEvent) => reportClientError(e.reason, "unhandledrejection");
    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onRejection);
    return () => {
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onRejection);
    };
  }, []);
  return null;
}
