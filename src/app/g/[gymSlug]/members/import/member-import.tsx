"use client";

import { gymBase } from "@/lib/gym-url";
import { useRef, useState, useTransition, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Download, FileSpreadsheet, Loader2, Upload } from "lucide-react";
import { toast } from "sonner";
import { StatusDot } from "@/components/status-dot";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import { cn } from "@/lib/utils";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDate } from "@/domain/dates";
import { IMPORT_COLUMNS, importTemplateCsv, MAX_IMPORT_ROWS, parseCsv, readImportSheet, sheetProblemMessage, TEMPLATE_FIELDS, toCsv, type ImportRow } from "@/domain/member-import";
import { formatMemberNumber } from "@/domain/member-search";
import { importMembersAction, previewMemberImportAction } from "../actions";

type Ok<R> = Awaited<R> extends infer A ? (A extends { ok: true; data: infer D } ? D : never) : never;
type Preview = Ok<ReturnType<typeof previewMemberImportAction>>;
type Result = Ok<ReturnType<typeof importMembersAction>>;
type RowResult = Preview["rows"][number];

const MAX_FILE_BYTES = 5 * 1024 * 1024;
const REQUIRED = new Set(["firstName", "lastName"]);

function download(name: string, csv: string) {
  const url = URL.createObjectURL(new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

/** One numbered step of the import (they happen in this order). */
function Step({ n, title, description, children }: { n: number; title: string; description?: ReactNode; children: ReactNode }) {
  return (
    <section aria-labelledby={`import-step-${n}`} className="grid gap-5 px-5 py-6 sm:px-7 lg:grid-cols-[260px_minmax(0,1fr)] lg:gap-10">
      <div className="flex items-start gap-3">
        <span aria-hidden className="grid size-7 shrink-0 place-content-center rounded-full bg-muted text-[13px] font-semibold tabular-nums">
          {n}
        </span>
        <div>
          <h2 id={`import-step-${n}`} className="text-[15px] font-semibold">
            {title}
          </h2>
          {description && <p className="mt-1 text-[13px] text-muted-foreground">{description}</p>}
        </div>
      </div>
      <div className="min-w-0">{children}</div>
    </section>
  );
}

function problemReport(rows: RowResult[]) {
  return toCsv([["Row", "Name", "Status", "Problems"], ...rows.map((r) => [String(r.line), r.name, r.status, r.messages.join(" | ")])]);
}

/** Read the first sheet of a CSV or .xlsx file into rows (in the browser; the server re-checks every row). */
async function readFile(file: File): Promise<{ rows: ImportRow[]; ignoredColumns: string[] }> {
  const name = file.name.toLowerCase();
  let sheet: unknown[][];
  if (name.endsWith(".csv")) sheet = parseCsv(await file.text());
  else if (name.endsWith(".xlsx")) {
    const { readSheet } = await import("read-excel-file/browser");
    sheet = (await readSheet(file)) as unknown[][];
  } else throw new Error("Choose a .csv or .xlsx file. Older .xls files: open them in Excel and save as .xlsx first.");
  const parsed = readImportSheet(sheet);
  if (parsed.problem) throw new Error(sheetProblemMessage(parsed.problem));
  return parsed;
}

export function MemberImport({ gymSlug, remaining }: { gymSlug: string; remaining: number }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [pending, startTransition] = useTransition();
  const [fileName, setFileName] = useState<string | null>(null);
  const [rows, setRows] = useState<ImportRow[] | null>(null);
  const [ignored, setIgnored] = useState<string[]>([]);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [show, setShow] = useState<"all" | "error" | "warning">("all");
  const [dragging, setDragging] = useState(false);

  const reset = () => {
    setFileName(null);
    setRows(null);
    setIgnored([]);
    setPreview(null);
    setResult(null);
    setError(null);
    setShow("all");
    if (input.current) input.current.value = "";
  };

  const onFile = (file: File | undefined) => {
    if (!file) return;
    reset();
    setFileName(file.name);
    startTransition(async () => {
      try {
        if (file.size > MAX_FILE_BYTES) throw new Error("The file is larger than 5 MB. Split it into smaller files.");
        const parsed = await readFile(file);
        const res = await previewMemberImportAction(gymSlug, { rows: parsed.rows });
        if (!res.ok) throw new Error(res.error);
        setRows(parsed.rows);
        setIgnored(parsed.ignoredColumns);
        setPreview(res.data);
      } catch (e) {
        setError(e instanceof Error ? e.message : "This file could not be read.");
      }
    });
  };

  const onImport = () =>
    startTransition(async () => {
      if (!rows) return;
      const res = await importMembersAction(gymSlug, { rows });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setResult(res.data);
      toast.success(res.data.imported === 1 ? "1 member imported." : `${res.data.imported} members imported.`);
      router.refresh();
    });

  if (result) {
    return (
      <section className="grid gap-5 rounded-[22px] border bg-card p-5 shadow-card sm:p-7">
        <div>
          <h2 className="type-section">
            <StatusDot tone="good" className="text-[1.0625rem] font-semibold text-foreground">
              Import complete
            </StatusDot>
          </h2>
          <p className="mt-2 text-sm text-muted-foreground">
            {result.imported === 1 ? "1 member was added" : `${result.imported.toLocaleString("en-IN")} members were added`} ({formatMemberNumber(result.firstNumber)} to {formatMemberNumber(result.lastNumber)}),{" "}
            {result.memberships === 1 ? "1 with a membership" : `${result.memberships.toLocaleString("en-IN")} with a membership`}.
          </p>
        </div>
        <div className="grid gap-4">
          {result.skipped.length > 0 && (
            <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] bg-warn/10 p-3 text-sm">
              <span>
                {result.skipped.length === 1 ? "1 row was skipped" : `${result.skipped.length} rows were skipped`} because of errors. Download them, fix them and import that file.
              </span>
              <Button variant="outline" size="sm" onClick={() => download("skipped-rows.csv", problemReport(result.skipped))}>
                <Download aria-hidden /> Skipped rows
              </Button>
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            <Button asChild>
              <Link href={`${gymBase(gymSlug)}/members`}>Go to members</Link>
            </Button>
            <Button variant="outline" onClick={reset}>
              Import another file
            </Button>
          </div>
        </div>
      </section>
    );
  }

  const counts = preview ? { ready: preview.rows.filter((r) => r.status === "ready").length, warning: preview.rows.filter((r) => r.status === "warning").length, error: preview.rows.filter((r) => r.status === "error").length } : null;
  const visible = preview ? preview.rows.filter((r) => show === "all" || r.status === show) : [];

  return (
    <div className="divide-y rounded-[22px] border bg-card shadow-card">
      <Step
        n={1}
        title="Prepare your file"
        description={`Use the template, or your own sheet with matching column titles. First row = column titles, one member per row, up to ${MAX_IMPORT_ROWS.toLocaleString("en-IN")} rows per file.`}
      >
        <div className="grid gap-4 text-sm">
          <Button variant="outline" className="justify-self-start" onClick={() => download("member-import-template.csv", importTemplateCsv())}>
            <Download aria-hidden /> Download template (CSV)
          </Button>
          <ul className="grid max-w-2xl gap-x-6 gap-y-1 text-muted-foreground sm:grid-cols-2">
            {TEMPLATE_FIELDS.map((f) => (
              <li key={f}>
                <span className="font-medium text-foreground">{IMPORT_COLUMNS[f].title}</span>
                {REQUIRED.has(f) ? " (required)" : ""}
              </li>
            ))}
          </ul>
          <ul className="max-w-3xl list-disc space-y-1 pl-5 text-muted-foreground">
            <li>A single &quot;Name&quot; column also works instead of first and last name.</li>
            <li>Dates: DD/MM/YYYY or YYYY-MM-DD (Excel date cells work as they are).</li>
            <li>
              Plan must match the name of one of your plans exactly. Give the membership start; if the end is empty it follows the plan&apos;s length. No invoice or payment is created for imported
              memberships.
            </li>
            <li>A member whose email already exists is skipped. Phone numbers that match an existing member are flagged but still imported.</li>
          </ul>
        </div>
      </Step>

      <Step n={2} title="Upload and check" description={`Nothing is saved until you confirm the import. You can add ${remaining.toLocaleString("en-IN")} more members on your plan.`}>
        <div className="grid gap-4">
          <input
            ref={input}
            type="file"
            accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            className="sr-only"
            id="import-file"
            onChange={(e) => onFile(e.target.files?.[0])}
          />
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              if (!pending) onFile(e.dataTransfer.files?.[0]);
            }}
            className={cn(
              "grid justify-items-center gap-3 rounded-[18px] border-2 border-dashed px-6 py-9 text-center transition-colors",
              dragging ? "border-primary bg-primary/5" : "border-border"
            )}
          >
            <FileSpreadsheet className="size-7 text-muted-foreground" aria-hidden />
            <p className="text-sm text-muted-foreground">{fileName ? fileName : "Drop a .csv or .xlsx file here, or"}</p>
            <Button onClick={() => input.current?.click()} disabled={pending}>
              {pending && !preview ? <Loader2 className="animate-spin" aria-hidden /> : <Upload aria-hidden />} {fileName ? "Choose another file" : "Choose a file"}
            </Button>
          </div>
          {error && (
            <p role="alert" className="rounded-[14px] bg-bad/10 p-3 text-sm">
              <StatusDot tone="bad" className="text-sm font-medium whitespace-normal text-bad-text">
                {error}
              </StatusDot>
            </p>
          )}
          {ignored.length > 0 && (
            <p className="text-sm text-muted-foreground">
              Columns not imported: {ignored.map((c) => `"${c}"`).join(", ")}.
            </p>
          )}
        </div>
      </Step>

      {preview && counts && (
        <Step
          n={3}
          title="Review and import"
          description={`${counts.ready + counts.warning} of ${preview.rows.length} rows can be imported${preview.withMembership ? `, ${preview.withMembership} with a membership` : ""}. Rows with errors are skipped.`}
        >
          <div className="grid gap-4">
            <div className="flex flex-wrap gap-x-5 gap-y-1">
              <StatusDot tone="good" className="text-sm">
                {counts.ready} ready
              </StatusDot>
              <StatusDot tone="warn" className="text-sm">
                {counts.warning} with warnings
              </StatusDot>
              <StatusDot tone="bad" className="text-sm">
                {counts.error} with errors
              </StatusDot>
            </div>
            {!preview.limit.allowed && preview.limit.message && (
              <p role="alert" className="rounded-[14px] bg-warn/10 p-3 text-sm">
                {preview.limit.message} This file would add {preview.importable} members, but only {preview.limit.remaining} fit. Import fewer rows, or upgrade the plan first.
              </p>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <Button onClick={onImport} disabled={pending || preview.importable === 0 || !preview.limit.allowed}>
                {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Upload aria-hidden />}
                {preview.importable === 1 ? "Import 1 member" : `Import ${preview.importable.toLocaleString("en-IN")} members`}
              </Button>
              {counts.error + counts.warning > 0 && (
                <Button variant="outline" onClick={() => download("import-problems.csv", problemReport(preview.rows.filter((r) => r.status !== "ready")))}>
                  <Download aria-hidden /> Download problems
                </Button>
              )}
              <Button variant="ghost" onClick={reset} disabled={pending}>
                Start over
              </Button>
              <NativeSelect value={show} onChange={(e) => setShow(e.target.value as typeof show)} className="ml-auto w-full sm:w-44" aria-label="Show rows">
                <option value="all">All rows</option>
                <option value="error">Errors only</option>
                <option value="warning">Warnings only</option>
              </NativeSelect>
            </div>
            <div className="max-h-[32rem] overflow-auto rounded-[14px] border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-16">Row</TableHead>
                    <TableHead>Name</TableHead>
                    <TableHead>Membership</TableHead>
                    <TableHead>Check</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {visible.map((r) => (
                    <TableRow key={r.line}>
                      <TableCell className="font-mono text-xs text-muted-foreground">{r.line}</TableCell>
                      <TableCell className="font-medium">{r.name}</TableCell>
                      <TableCell className="text-xs">
                        {r.plan ? (
                          <>
                            <span className="block">{r.plan.name}</span>
                            <span className="block text-muted-foreground">
                              {formatDate(r.plan.startDate)} to {formatDate(r.plan.endDate)}, {r.plan.state}
                            </span>
                          </>
                        ) : (
                          <span className="text-muted-foreground">None</span>
                        )}
                      </TableCell>
                      <TableCell className="text-xs">
                        {r.status === "ready" ? (
                          <StatusDot tone="good">Ready</StatusDot>
                        ) : (
                          <ul className="space-y-0.5">
                            {r.messages.map((m) => (
                              <li key={m}>
                                <StatusDot tone={r.status === "error" ? "bad" : "warn"} className={cn("whitespace-normal", r.status === "error" ? "text-bad-text" : "text-warn-text")}>
                                  {m}
                                </StatusDot>
                              </li>
                            ))}
                          </ul>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                  {visible.length === 0 && (
                    <TableRow>
                      <TableCell colSpan={4} className="py-6 text-center text-muted-foreground">
                        No rows to show.
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </div>
          </div>
        </Step>
      )}
    </div>
  );
}
