"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { FlaskConical, RotateCcw, Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { UpgradeDialog } from "@/components/app/upgrade-dialog";
import { ApiError } from "@/lib/api";
import { resetDemo, DEMO_COPY } from "@/lib/demo";
import { timeUntil } from "@/lib/format";
import { useWorkspace } from "./context";

/** Demo badge, expiry, reset and "save your work" for temporary rooms. */
export function DemoControls() {
  const { detail, me } = useWorkspace();
  const router = useRouter();
  const [, tick] = useState(0);
  const [confirm, setConfirm] = useState(false);
  const [upgrade, setUpgrade] = useState(false);
  const [busy, setBusy] = useState(false);
  const { demo, expiresAt } = detail.room;

  useEffect(() => {
    if (!expiresAt) return;
    const t = setInterval(() => tick((n) => n + 1), 30_000);
    return () => clearInterval(t);
  }, [expiresAt]);

  if (!demo && !(me.isGuest && expiresAt)) return null;

  const reset = async () => {
    setBusy(true);
    try {
      const res = await resetDemo(detail.room.id);
      router.replace(`/room/${res.roomId}`);
    } catch (e) {
      toast.error((e as ApiError).message);
      setBusy(false);
    }
  };

  return (
    <div className="flex shrink-0 items-center gap-1.5">
      <Tooltip>
        <TooltipTrigger asChild>
          <span
            data-testid="demo-badge"
            className="inline-flex items-center gap-1 rounded-md border border-warning/35 bg-warning/12 px-1.5 py-0.5 text-[11px] font-medium text-warning"
          >
            <FlaskConical className="size-3" aria-hidden="true" />
            {demo ? "Demo" : "Guest"}
            {expiresAt && <span className="hidden font-normal opacity-85 md:inline">· ends {timeUntil(expiresAt)}</span>}
          </span>
        </TooltipTrigger>
        <TooltipContent className="max-w-64">
          {demo ? `${DEMO_COPY[demo].title}: a temporary room just for you.` : "A guest room."}
          {expiresAt && <> It is deleted {timeUntil(expiresAt)}.</>}
        </TooltipContent>
      </Tooltip>
      {demo && (
        <Tooltip>
          <TooltipTrigger asChild>
            <Button variant="ghost" size="icon" className="size-7 text-muted-foreground" onClick={() => setConfirm(true)} aria-label="Reset demo" data-testid="demo-reset">
              <RotateCcw className="size-3.5" />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Reset demo</TooltipContent>
        </Tooltip>
      )}
      {me.isGuest && (
        <Button size="sm" variant="outline" className="hidden h-7 border-brand/40 bg-brand-soft px-2 text-xs text-brand hover:bg-brand-soft/80 lg:inline-flex" onClick={() => setUpgrade(true)}>
          <Save className="size-3.5" /> Save your work
        </Button>
      )}
      <AlertDialog open={confirm} onOpenChange={setConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Start this demo over?</AlertDialogTitle>
            <AlertDialogDescription>This room, its files and chat are deleted and you get a fresh copy of the same scenario.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={reset} disabled={busy}>Reset demo</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <UpgradeDialog open={upgrade} onOpenChange={setUpgrade} />
    </div>
  );
}
