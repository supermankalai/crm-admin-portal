"use client";

import { useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CheckCircle2, Download, FileUp, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Segmented } from "@/components/ui/segmented";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDate } from "@/domain/dates";
import { EXPENSE_METHOD_LABELS, expenseImportTemplateCsv, expenseSheetProblemMessage, readExpenseSheet, type ExpenseImportRow } from "@/domain/expenses";
import { parseCsv } from "@/domain/member-import";
import { formatMoney } from "@/domain/money";
import { cn } from "@/lib/utils";
import { importExpensesAction, previewExpenseImportAction } from "../actions";

type Preview = Extract<Awaited<ReturnType<typeof previewExpenseImportAction>>, { ok: true }>["data"];
type Result = { imported: number; skippedRepeats: number; errors: number };

const MAX_FILE_BYTES = 5 * 1024 * 1024;

async function readFile(file: File): Promise<{ rows: ExpenseImportRow[]; ignoredColumns: string[] }> {
  const name = file.name.toLowerCase();
  let sheet: unknown[][];
  if (name.endsWith(".csv")) sheet = parseCsv(await file.text());
  else if (name.endsWith(".xlsx")) {
    const { readSheet } = await import("read-excel-file/browser");
    sheet = (await readSheet(file)) as unknown[][];
  } else throw new Error("Choose a .csv or .xlsx file. Older .xls files: open them in Excel and save as .xlsx first.");
  const parsed = readExpenseSheet(sheet);
  if (parsed.problem) throw new Error(expenseSheetProblemMessage(parsed.problem));
  return parsed;
}

/** Upload a sheet, see every row checked, then import (repeats only when ticked). */
export function ExpenseImport({ gymSlug, listHref }: { gymSlug: string; listHref: string }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [pending, start] = useTransition();
  const [fileName, setFileName] = useState<string | null>(null);
  const [rows, setRows] = useState<ExpenseImportRow[] | null>(null);
  const [ignored, setIgnored] = useState<string[]>([]);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [includeRepeats, setIncludeRepeats] = useState(false);
  const [show, setShow] = useState<"all" | "error" | "repeat">("all");

  const reset = () => {
    setFileName(null);
    setRows(null);
    setIgnored([]);
    setPreview(null);
    setResult(null);
    setError(null);
    setIncludeRepeats(false);
    setShow("all");
    if (input.current) input.current.value = "";
  };

  const onFile = (file: File | undefined) => {
    if (!file) return;
    reset();
    setFileName(file.name);
    start(async () => {
      try {
        if (file.size > MAX_FILE_BYTES) throw new Error("The file is larger than 5 MB. Split it into smaller files.");
        const parsed = await readFile(file);
        const res = await previewExpenseImportAction(gymSlug, { rows: parsed.rows });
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
    start(async () => {
      if (!rows) return;
      const res = await importExpensesAction(gymSlug, { rows, includeRepeats });
      if (!res.ok) return void setError(res.error);
      setResult(res.data);
      toast.success(res.data.imported === 1 ? "1 expense imported." : `${res.data.imported} expenses imported.`);
      router.refresh();
    });

  const template = () => {
    const blob = new Blob([`\uFEFF${expenseImportTemplateCsv()}`], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "expenses-template.csv";
    a.click();
    URL.revokeObjectURL(a.href);
  };

  if (result) {
    return (
      <section className="grid justify-items-center gap-3 rounded-[22px] border bg-card px-6 py-12 text-center shadow-card">
        <CheckCircle2 className="size-10 text-good-text" aria-hidden />
        <h2 className="type-section">{result.imported === 1 ? "1 expense imported" : `${result.imported} expenses imported`}</h2>
        <p className="max-w-md text-sm text-muted-foreground">
          {[result.skippedRepeats ? `${result.skippedRepeats} that looked like repeats were skipped.` : "", result.errors ? `${result.errors} rows with problems were left out.` : ""].filter(Boolean).join(" ") || "Every row went in."}
        </p>
        <div className="mt-2 flex gap-2">
          <Button variant="outline" onClick={reset}>
            Import another file
          </Button>
          <Button asChild>
            <Link href={listHref}>See expenses</Link>
          </Button>
        </div>
      </section>
    );
  }

  const checks = preview?.checks ?? [];
  const visible = show === "all" ? checks : checks.filter((c) => c.state === show);
  const willImport = (preview?.ok ?? 0) + (includeRepeats ? (preview?.repeats ?? 0) : 0);

  return (
    <div className="grid gap-6">
      <section className="grid gap-4 rounded-[22px] border bg-card p-5 shadow-card sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="type-section">Your file</h2>
            <p className="mt-1 text-[13px] text-muted-foreground">Columns: Date, Amount, Category (must match one in Setup › Expenses), and optionally Paid to, What for, Paid with, GST, Bill no. Up to 1,000 rows.</p>
          </div>
          <Button variant="outline" onClick={template}>
            <Download aria-hidden /> Template
          </Button>
        </div>
        <label className={cn("flex cursor-pointer flex-col items-center gap-2 rounded-[16px] border border-dashed px-6 py-10 text-center transition-colors hover:border-foreground/30", pending && "pointer-events-none opacity-60")}>
          {pending && !preview ? <Loader2 className="size-6 animate-spin text-muted-foreground" aria-hidden /> : <FileUp className="size-6 text-muted-foreground" aria-hidden />}
          <span className="font-medium">{fileName ?? "Choose a CSV or Excel file"}</span>
          <span className="text-xs text-muted-foreground">.csv or .xlsx, up to 5 MB</span>
          <input ref={input} type="file" accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="sr-only" onChange={(e) => onFile(e.target.files?.[0])} />
        </label>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        {ignored.length > 0 && <p className="text-xs text-muted-foreground">Columns not used: {ignored.join(", ")}.</p>}
      </section>

      {preview && (
        <section className="overflow-hidden rounded-[22px] border bg-card shadow-card">
          <div className="flex flex-wrap items-center gap-3 border-b px-4 py-3.5 sm:px-5">
            <Segmented
              label="Show rows"
              items={[
                { key: "all", label: "All", count: checks.length },
                { key: "error", label: "Problems", count: preview.errors },
                { key: "repeat", label: "Look like repeats", count: preview.repeats },
              ]}
              active={show}
              onSelect={(k) => setShow(k as typeof show)}
            />
            <p className="ml-auto text-sm text-muted-foreground">
              {preview.ok} ready{preview.errors ? `, ${preview.errors} with problems (left out)` : ""}
            </p>
          </div>
          <div className="max-h-[28rem] overflow-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-5">Row</TableHead>
                  <TableHead>Date</TableHead>
                  <TableHead>Category</TableHead>
                  <TableHead>Paid to / what for</TableHead>
                  <TableHead>Paid with</TableHead>
                  <TableHead className="pr-5 text-right">Amount</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {visible.map((c) =>
                  c.state === "error" ? (
                    <TableRow key={c.line} className="bg-bad/5">
                      <TableCell className="pl-5 tabular-nums">{c.line}</TableCell>
                      <TableCell colSpan={5} className="pr-5 text-sm text-bad-text">
                        {c.errors.join(" ")}
                      </TableCell>
                    </TableRow>
                  ) : (
                    <TableRow key={c.line} className={c.state === "repeat" ? "bg-warn/8" : undefined}>
                      <TableCell className="pl-5 tabular-nums">{c.line}</TableCell>
                      <TableCell className="whitespace-nowrap tabular-nums">{formatDate(c.spentOn)}</TableCell>
                      <TableCell>{c.category}</TableCell>
                      <TableCell>
                        {[c.vendor, c.title].filter(Boolean).join(", ") || <span className="text-muted-foreground">—</span>}
                        {c.state === "repeat" && <span className="block text-xs text-warn-text">Looks like one already saved</span>}
                      </TableCell>
                      <TableCell>{EXPENSE_METHOD_LABELS[c.method]}</TableCell>
                      <TableCell className="pr-5 text-right tabular-nums">{formatMoney(c.amountMinor, preview.currency)}</TableCell>
                    </TableRow>
                  )
                )}
              </TableBody>
            </Table>
          </div>
          <div className="flex flex-wrap items-center gap-3 border-t px-4 py-3.5 sm:px-5">
            {preview.repeats > 0 && (
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" className="size-4" checked={includeRepeats} onChange={(e) => setIncludeRepeats(e.target.checked)} />
                Import the {preview.repeats} {preview.repeats === 1 ? "repeat" : "repeats"} too
              </label>
            )}
            <div className="ml-auto flex gap-2">
              <Button variant="outline" disabled={pending} onClick={reset}>
                Start over
              </Button>
              <Button disabled={pending || willImport === 0} onClick={onImport}>
                {pending && <Loader2 className="animate-spin" aria-hidden />} Import {willImport} {willImport === 1 ? "expense" : "expenses"}
              </Button>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
