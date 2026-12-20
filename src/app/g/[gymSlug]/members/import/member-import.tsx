"use client";

import { gymBase } from "@/lib/gym-url";
import { useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, CheckCircle2, Download, FileSpreadsheet, Loader2, Upload, XCircle } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { NativeSelect } from "@/components/ui/native-select";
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
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <CheckCircle2 className="size-5 text-emerald-600" aria-hidden /> Import complete
          </CardTitle>
          <CardDescription>
            {result.imported === 1 ? "1 member was added" : `${result.imported.toLocaleString("en-IN")} members were added`} ({formatMemberNumber(result.firstNumber)} to {formatMemberNumber(result.lastNumber)}),{" "}
            {result.memberships === 1 ? "1 with a membership" : `${result.memberships.toLocaleString("en-IN")} with a membership`}.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {result.skipped.length > 0 && (
            <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-sm">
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
        </CardContent>
      </Card>
    );
  }

  const counts = preview ? { ready: preview.rows.filter((r) => r.status === "ready").length, warning: preview.rows.filter((r) => r.status === "warning").length, error: preview.rows.filter((r) => r.status === "error").length } : null;
  const visible = preview ? preview.rows.filter((r) => show === "all" || r.status === show) : [];

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle>1. Prepare your file</CardTitle>
          <CardDescription>
            Use the template, or your own sheet with matching column titles. First row = column titles, one member per row, up to {MAX_IMPORT_ROWS.toLocaleString("en-IN")} rows per file.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <Button variant="outline" onClick={() => download("member-import-template.csv", importTemplateCsv())}>
            <Download aria-hidden /> Download template (CSV)
          </Button>
          <ul className="grid gap-x-6 gap-y-1 text-muted-foreground sm:grid-cols-2">
            {TEMPLATE_FIELDS.map((f) => (
              <li key={f}>
                <span className="font-medium text-foreground">{IMPORT_COLUMNS[f].title}</span>
                {REQUIRED.has(f) ? " (required)" : ""}
              </li>
            ))}
          </ul>
          <ul className="list-disc space-y-1 pl-5 text-muted-foreground">
            <li>A single &quot;Name&quot; column also works instead of first and last name.</li>
            <li>Dates: DD/MM/YYYY or YYYY-MM-DD (Excel date cells work as they are).</li>
            <li>
              Plan must match the name of one of your plans exactly. Give the membership start; if the end is empty it follows the plan&apos;s length. No invoice or payment is created for imported
              memberships.
            </li>
            <li>A member whose email already exists is skipped. Phone numbers that match an existing member are flagged but still imported.</li>
          </ul>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>2. Upload and check</CardTitle>
          <CardDescription>Nothing is saved until you confirm the import. You can add {remaining.toLocaleString("en-IN")} more members on your plan.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <input
            ref={input}
            type="file"
            accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            className="sr-only"
            id="import-file"
            onChange={(e) => onFile(e.target.files?.[0])}
          />
          <div className="flex flex-wrap items-center gap-3">
            <Button onClick={() => input.current?.click()} disabled={pending}>
              {pending && !preview ? <Loader2 className="animate-spin" aria-hidden /> : <Upload aria-hidden />} Choose CSV or Excel file
            </Button>
            {fileName && (
              <span className="flex items-center gap-1.5 text-sm text-muted-foreground">
                <FileSpreadsheet className="size-4" aria-hidden /> {fileName}
              </span>
            )}
          </div>
          {error && (
            <p role="alert" className="flex items-start gap-2 rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-sm">
              <XCircle className="mt-0.5 size-4 shrink-0 text-red-600" aria-hidden /> {error}
            </p>
          )}
          {ignored.length > 0 && (
            <p className="text-sm text-muted-foreground">
              Columns not imported: {ignored.map((c) => `"${c}"`).join(", ")}.
            </p>
          )}
        </CardContent>
      </Card>

      {preview && counts && (
        <Card>
          <CardHeader>
            <CardTitle>3. Review and import</CardTitle>
            <CardDescription>
              {counts.ready + counts.warning} of {preview.rows.length} rows can be imported
              {preview.withMembership ? `, ${preview.withMembership} with a membership` : ""}. Rows with errors are skipped.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex flex-wrap gap-2 text-sm">
              <Badge variant="success">{counts.ready} ready</Badge>
              <Badge variant="warning">{counts.warning} with warnings</Badge>
              <Badge variant="danger">{counts.error} with errors</Badge>
            </div>
            {!preview.limit.allowed && preview.limit.message && (
              <p role="alert" className="rounded-lg border border-violet-500/30 bg-violet-500/10 p-3 text-sm">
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
            <div className="max-h-[32rem] overflow-auto rounded-md border">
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
                              {formatDate(r.plan.startDate)} – {formatDate(r.plan.endDate)} · {r.plan.state}
                            </span>
                          </>
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </TableCell>
                      <TableCell className="text-xs">
                        {r.status === "ready" ? (
                          <span className="flex items-center gap-1 text-emerald-700 dark:text-emerald-400">
                            <CheckCircle2 className="size-3.5" aria-hidden /> Ready
                          </span>
                        ) : (
                          <ul className="space-y-0.5">
                            {r.messages.map((m) => (
                              <li key={m} className={`flex items-start gap-1 ${r.status === "error" ? "text-red-700 dark:text-red-400" : "text-amber-700 dark:text-amber-400"}`}>
                                {r.status === "error" ? <XCircle className="mt-0.5 size-3.5 shrink-0" aria-hidden /> : <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden />}
                                {m}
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
          </CardContent>
        </Card>
      )}
    </div>
  );
}
