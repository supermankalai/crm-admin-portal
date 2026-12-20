import { isDateString, type DateString } from "./dates";

/**
 * Bulk member import: reading a CSV or Excel sheet into plain rows. Pure, so the browser (which
 * reads the file) and the server (which validates every row again) share the same rules.
 */

export const MAX_IMPORT_ROWS = 1000;

export const IMPORT_FIELDS = [
  "firstName",
  "lastName",
  "fullName",
  "email",
  "phone",
  "dateOfBirth",
  "address",
  "emergencyName",
  "emergencyPhone",
  "emergencyRelation",
  "healthNotes",
  "memberSince",
  "plan",
  "membershipStart",
  "membershipEnd",
  "classCredits",
] as const;
export type ImportField = (typeof IMPORT_FIELDS)[number];

/** One spreadsheet row: the cells we recognised, as text, plus its line number in the file. */
export type ImportRow = Partial<Record<ImportField, string>> & { line: number };

/** Column titles in the template, and the other titles we accept for each field. */
export const IMPORT_COLUMNS: Record<ImportField, { title: string; aliases: string[] }> = {
  firstName: { title: "First name", aliases: ["firstname", "given name"] },
  lastName: { title: "Last name", aliases: ["lastname", "surname", "family name"] },
  fullName: { title: "Name", aliases: ["full name", "member name"] },
  email: { title: "Email", aliases: ["email address", "e mail", "mail"] },
  phone: { title: "Phone", aliases: ["mobile", "mobile number", "phone number", "contact number", "mobile no", "phone no"] },
  dateOfBirth: { title: "Date of birth", aliases: ["dob", "birth date", "birthday"] },
  address: { title: "Address", aliases: [] },
  emergencyName: { title: "Emergency contact name", aliases: ["emergency contact", "emergency name"] },
  emergencyPhone: { title: "Emergency contact phone", aliases: ["emergency phone", "emergency number", "emergency contact number"] },
  emergencyRelation: { title: "Emergency contact relation", aliases: ["emergency relation", "relation", "relationship"] },
  healthNotes: { title: "Health notes", aliases: ["health", "medical notes", "medical conditions"] },
  memberSince: { title: "Member since", aliases: ["joined", "joined on", "join date", "joining date", "date joined"] },
  plan: { title: "Plan", aliases: ["membership plan", "membership", "plan name", "package"] },
  membershipStart: { title: "Membership start", aliases: ["start date", "plan start", "membership start date"] },
  membershipEnd: { title: "Membership end", aliases: ["end date", "plan end", "expiry", "expiry date", "valid till", "valid until", "membership end date"] },
  classCredits: { title: "Class credits left", aliases: ["credits left", "class credits", "credits"] },
};

/** Columns in the downloadable template (full name is accepted but not offered). */
export const TEMPLATE_FIELDS: readonly ImportField[] = IMPORT_FIELDS.filter((f) => f !== "fullName");

function normaliseHeader(value: string): string {
  return value
    .toLowerCase()
    .replace(/[*()]/g, "")
    .replace(/[_\-./]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const HEADER_LOOKUP = new Map<string, ImportField>(
  IMPORT_FIELDS.flatMap((f) => [IMPORT_COLUMNS[f].title, ...IMPORT_COLUMNS[f].aliases].map((t) => [normaliseHeader(t), f] as const))
);

export type SheetProblem = { kind: "empty" } | { kind: "noName" } | { kind: "tooMany"; rows: number } | { kind: "duplicateColumn"; title: string };

export type ParsedSheet = { rows: ImportRow[]; ignoredColumns: string[]; problem: SheetProblem | null };

/** A spreadsheet cell as text. Excel dates arrive as Date objects (UTC midnight). */
export function cellText(value: unknown): string {
  if (value === null || value === undefined || typeof value === "boolean") return "";
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? "" : value.toISOString().slice(0, 10);
  if (typeof value === "number") return Number.isFinite(value) ? (Number.isInteger(value) ? value.toFixed(0) : String(value)) : "";
  return String(value).trim();
}

/** Turn a sheet (first row = column titles) into import rows. Blank rows are skipped. */
export function readImportSheet(sheet: readonly (readonly unknown[])[]): ParsedSheet {
  const headerIndex = sheet.findIndex((r) => r.some((c) => cellText(c) !== ""));
  if (headerIndex === -1) return { rows: [], ignoredColumns: [], problem: { kind: "empty" } };

  const columns = new Map<number, ImportField>();
  const ignoredColumns: string[] = [];
  const seen = new Set<ImportField>();
  for (const [i, cell] of sheet[headerIndex].entries()) {
    const title = cellText(cell);
    if (!title) continue;
    const field = HEADER_LOOKUP.get(normaliseHeader(title));
    if (!field) {
      ignoredColumns.push(title);
      continue;
    }
    if (seen.has(field)) return { rows: [], ignoredColumns, problem: { kind: "duplicateColumn", title } };
    seen.add(field);
    columns.set(i, field);
  }
  if (!seen.has("fullName") && !(seen.has("firstName") && seen.has("lastName"))) return { rows: [], ignoredColumns, problem: { kind: "noName" } };

  const rows: ImportRow[] = [];
  for (let i = headerIndex + 1; i < sheet.length; i++) {
    const row: ImportRow = { line: i + 1 };
    let filled = false;
    for (const [col, field] of columns) {
      const text = cellText(sheet[i][col]);
      if (text) {
        row[field] = text;
        filled = true;
      }
    }
    if (filled) rows.push(row);
  }
  if (!rows.length) return { rows, ignoredColumns, problem: { kind: "empty" } };
  if (rows.length > MAX_IMPORT_ROWS) return { rows: [], ignoredColumns, problem: { kind: "tooMany", rows: rows.length } };
  return { rows, ignoredColumns, problem: null };
}

export function sheetProblemMessage(problem: SheetProblem): string {
  switch (problem.kind) {
    case "empty":
      return "The file has no member rows.";
    case "noName":
      return 'The file needs a "First name" and "Last name" column (or a single "Name" column). Download the template to see the expected columns.';
    case "tooMany":
      return `The file has ${problem.rows.toLocaleString("en-IN")} rows. Import at most ${MAX_IMPORT_ROWS.toLocaleString("en-IN")} at a time: split it into smaller files.`;
    case "duplicateColumn":
      return `The column "${problem.title}" appears twice. Remove one of them.`;
  }
}

/** Minimal RFC 4180 CSV reader: quoted fields, escaped quotes, CRLF, a leading BOM. The delimiter (comma, semicolon or tab) is taken from the first line. */
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^﻿/, "");
  const firstLine = src.slice(0, src.search(/\r?\n|$/));
  const delimiter = [",", ";", "\t"].reduce((best, d) => (firstLine.split(d).length > firstLine.split(best).length ? d : best), ",");
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"' && field === "") quoted = true;
    else if (ch === delimiter) {
      row.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += ch;
  }
  if (field !== "" || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

function csvCell(value: string): string {
  return /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

export function toCsv(rows: readonly (readonly string[])[]): string {
  return rows.map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

/** The downloadable template: column titles and two example rows. */
export function importTemplateCsv(): string {
  const example: Partial<Record<ImportField, string>>[] = [
    { firstName: "Ravi", lastName: "Kumar", email: "ravi@example.com", phone: "9876543210", dateOfBirth: "17/05/1990", address: "12 MG Road, Bengaluru", emergencyName: "Lata Kumar", emergencyPhone: "9900011111", emergencyRelation: "Mother", memberSince: "01/01/2025", plan: "Quarterly", membershipStart: "01/10/2026", membershipEnd: "29/12/2026" },
    { firstName: "Priya", lastName: "S", phone: "9123456780" },
  ];
  return toCsv([TEMPLATE_FIELDS.map((f) => IMPORT_COLUMNS[f].title), ...example.map((r) => TEMPLATE_FIELDS.map((f) => r[f] ?? ""))]);
}

/**
 * A date cell as YYYY-MM-DD. Accepts YYYY-MM-DD (also with / or .) and day-first dates
 * (DD/MM/YYYY, DD-MM-YYYY, DD.MM.YYYY). Returns null for an empty cell, "invalid" otherwise.
 */
export function parseImportDate(value: string | undefined): DateString | null | "invalid" {
  const v = value?.trim() ?? "";
  if (!v) return null;
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(v);
  let iso: string | null = m ? `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}` : null;
  if (!iso) {
    m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(v);
    if (m) iso = `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  }
  return iso && isDateString(iso) ? iso : "invalid";
}

/** "Ravi Kumar" → Ravi / Kumar; "Anand" → Anand / "" (the row then needs a last name). */
export function splitFullName(fullName: string): { firstName: string; lastName: string } {
  const parts = fullName.trim().split(/\s+/);
  if (parts.length === 1) return { firstName: parts[0], lastName: "" };
  return { firstName: parts.slice(0, -1).join(" "), lastName: parts[parts.length - 1] };
}
