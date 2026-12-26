"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { ArrowLeft, FileDown } from "lucide-react";
import { formatClock, type InterviewState } from "@codesync/shared";
import { Button } from "@/components/ui/button";
import { FullPageSpinner } from "@/components/app/spinner";
import { LogoMark } from "@/components/app/logo";
import { useRequireAuth } from "@/lib/use-require-auth";
import { api, ApiError } from "@/lib/api";

interface Submission { id: string; at: string; withTests: boolean; status: string; revision: string; verified: boolean; passed: number | null; total: number | null; by: string; language: string }
interface Report {
  room: string;
  interview: InterviewState;
  interviewer: string;
  startedAt: string | null;
  endedAt: string | null;
  notes: string;
  summary: { totalRuns: number; testRuns: number; best: Submission | null; last: Submission | null; bestPercent: number | null; usedMs: number; submissions: Submission[] };
  finalCode: { source: string; fileName: string; revision: string } | null;
  generatedAt: string;
}

const fmt = (iso: string | null) => (iso ? new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : "—");

/** A print-friendly interview report; "Export PDF" uses the browser's Save as PDF. */
export default function ReportPage() {
  const { id } = useParams<{ id: string }>();
  const { user, loading } = useRequireAuth();
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    api<{ report: Report }>(`/interviews/${id}/report`).then((r) => {
      setReport(r.report);
      document.title = `${r.report.interview.title} report · CodeSync`;
    }, (e: ApiError) => setError(e.message));
  }, [id, user]);

  if (loading || !user || (!report && !error)) return <FullPageSpinner label="Loading report" />;
  if (error || !report) {
    return (
      <div className="grid min-h-dvh place-items-center p-6 text-center">
        <div><p className="font-medium">Can&apos;t open this report</p><p className="mt-1 text-sm text-muted-foreground">{error}</p></div>
      </div>
    );
  }

  const { interview: iv, summary } = report;
  const candidates = [...new Set(summary.submissions.map((s) => s.by))].filter((n) => n !== report.interviewer);
  const visible = iv.testCases.filter((t) => !t.hidden).length;

  return (
    <div className="min-h-dvh bg-[#eef0f4] py-8 text-[#14161c] print:bg-white print:py-0">
      <div className="mx-auto mb-4 flex max-w-[820px] items-center justify-between px-4 print:hidden">
        <Button variant="ghost" asChild className="text-[#14161c] hover:bg-black/5 hover:text-[#14161c]"><Link href={`/room/${iv.roomId}`}><ArrowLeft /> Back to room</Link></Button>
        <Button onClick={() => window.print()} data-testid="export-pdf"><FileDown /> Export PDF</Button>
      </div>
      <article className="mx-auto max-w-[820px] rounded-xl bg-white px-10 py-10 shadow-sm print:max-w-none print:rounded-none print:px-0 print:py-0 print:shadow-none">
        <header className="flex items-start justify-between gap-6 border-b border-black/10 pb-6">
          <div>
            <p className="text-xs font-medium tracking-wide text-[#5b5f6b] uppercase">Interview report · {report.room}</p>
            <h1 className="mt-1 text-2xl font-semibold tracking-tight">{iv.title}</h1>
            <p className="mt-1 text-sm text-[#4a4e59]">
              {iv.difficulty ? <span className="capitalize">{iv.difficulty} · </span> : null}
              {iv.language === "python" ? "Python" : "JavaScript"} · {Math.round(iv.durationMs / 60000)} minutes · status {iv.status}
            </p>
          </div>
          <LogoMark className="size-9 shrink-0" />
        </header>

        <section className="grid grid-cols-2 gap-x-8 gap-y-3 border-b border-black/10 py-6 text-sm sm:grid-cols-4">
          <Fact label="Interviewer" value={report.interviewer} />
          <Fact label="Candidate" value={candidates.join(", ") || "—"} />
          <Fact label="Started" value={fmt(report.startedAt)} />
          <Fact label="Ended" value={fmt(report.endedAt)} />
          <Fact label="Best score" value={summary.best ? `${summary.best.passed}/${summary.best.total} (${summary.bestPercent}%)` : "No test runs"} strong />
          <Fact label="Final score" value={summary.last ? `${summary.last.passed}/${summary.last.total}` : "—"} strong />
          <Fact label="Time used" value={formatClock(summary.usedMs)} />
          <Fact label="Runs" value={`${summary.totalRuns} (${summary.testRuns} with tests)`} />
        </section>

        <section className="border-b border-black/10 py-6">
          <h2 className="mb-2 text-sm font-semibold">Tests</h2>
          <p className="mb-3 text-xs text-[#5b5f6b]">{visible} visible, {iv.testCases.length - visible} hidden from the candidate.</p>
          <table className="w-full text-left text-xs">
            <thead className="text-[#5b5f6b]"><tr><th className="py-1 pr-3 font-medium">Name</th><th className="py-1 pr-3 font-medium">Arguments</th><th className="py-1 pr-3 font-medium">Expected</th><th className="py-1 font-medium">Visibility</th></tr></thead>
            <tbody>
              {iv.testCases.map((t) => (
                <tr key={t.id} className="border-t border-black/5 align-top">
                  <td className="py-1.5 pr-3">{t.name}</td>
                  <td className="py-1.5 pr-3 font-mono break-all">{t.input}</td>
                  <td className="py-1.5 pr-3 font-mono break-all">{t.expected}</td>
                  <td className="py-1.5">{t.hidden ? "Hidden" : "Visible"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <section className="border-b border-black/10 py-6">
          <h2 className="mb-3 text-sm font-semibold">Submission history</h2>
          {summary.submissions.length === 0 ? <p className="text-sm text-[#5b5f6b]">No runs.</p> : (
            <table className="w-full text-left text-xs">
              <thead className="text-[#5b5f6b]"><tr><th className="py-1 pr-3 font-medium">Time</th><th className="py-1 pr-3 font-medium">By</th><th className="py-1 pr-3 font-medium">Result</th><th className="py-1 pr-3 font-medium">Executed</th><th className="py-1 font-medium">Revision</th></tr></thead>
              <tbody>
                {summary.submissions.map((s) => (
                  <tr key={s.id} className="border-t border-black/5">
                    <td className="py-1.5 pr-3 tabular-nums">{new Date(s.at).toLocaleTimeString()}</td>
                    <td className="py-1.5 pr-3">{s.by}</td>
                    <td className="py-1.5 pr-3 tabular-nums">{s.total ? `${s.passed}/${s.total} tests` : s.status}</td>
                    <td className="py-1.5 pr-3">{s.withTests ? (s.verified ? "Verified" : "Candidate's browser") : "—"}</td>
                    <td className="py-1.5 font-mono">{s.revision.slice(0, 12)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <p className="mt-3 text-[11px] text-[#5b5f6b]">&quot;Verified&quot; runs were executed by the interviewer&apos;s browser or the server runner, not the candidate&apos;s.</p>
        </section>

        <section className="border-b border-black/10 py-6">
          <h2 className="mb-2 text-sm font-semibold">Interviewer notes</h2>
          <p className="text-sm whitespace-pre-wrap text-[#2b2e36]">{report.notes.trim() || "No notes."}</p>
        </section>

        <section className="py-6 print:break-before-page">
          <h2 className="mb-2 text-sm font-semibold">Final code {report.finalCode && <span className="font-normal text-[#5b5f6b]">· {report.finalCode.fileName} · revision {report.finalCode.revision.slice(0, 12)}</span>}</h2>
          {report.finalCode ? (
            <pre className="overflow-x-auto rounded-lg border border-black/10 bg-[#f6f7f9] p-4 font-mono text-[11px] leading-relaxed whitespace-pre-wrap print:overflow-visible">{report.finalCode.source}</pre>
          ) : <p className="text-sm text-[#5b5f6b]">No code was run during the interview.</p>}
        </section>

        <footer className="border-t border-black/10 pt-4 text-[11px] text-[#5b5f6b]">Generated by CodeSync on {fmt(report.generatedAt)}.</footer>
      </article>
    </div>
  );
}

function Fact({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div>
      <p className="text-[11px] text-[#5b5f6b]">{label}</p>
      <p className={strong ? "font-semibold" : ""}>{value}</p>
    </div>
  );
}
