import { describe, expect, it } from "vitest";
import { cellText, importTemplateCsv, MAX_IMPORT_ROWS, parseCsv, parseImportDate, readImportSheet, splitFullName } from "@/domain/member-import";
import { can } from "@/domain/permissions";

describe("member import: reading files", () => {
  it("parses CSV with quotes, escaped quotes, CRLF, a BOM and semicolons", () => {
    expect(parseCsv('﻿First name,Address\r\nRavi,"12, MG Road ""A"""\r\n')).toEqual([
      ["First name", "Address"],
      ["Ravi", '12, MG Road "A"'],
    ]);
    expect(parseCsv("a;b\n1;2")).toEqual([
      ["a", "b"],
      ["1", "2"],
    ]);
    expect(parseCsv('a,b\n"line\nbreak",x')).toEqual([
      ["a", "b"],
      ["line\nbreak", "x"],
    ]);
  });

  it("matches column titles loosely and reports unknown columns", () => {
    const sheet = readImportSheet([
      ["FIRST_NAME", "Last Name*", "Mobile No", "DOB", "Valid till", "Locker"],
      ["Ravi", "Kumar", 9876543210, new Date(Date.UTC(1990, 4, 17)), "31/12/2026", "12"],
      ["", "", "", "", "", ""],
      ["Priya", "S", "", "", "", ""],
    ]);
    expect(sheet.problem).toBeNull();
    expect(sheet.ignoredColumns).toEqual(["Locker"]);
    expect(sheet.rows).toEqual([
      { line: 2, firstName: "Ravi", lastName: "Kumar", phone: "9876543210", dateOfBirth: "1990-05-17", membershipEnd: "31/12/2026" },
      { line: 4, firstName: "Priya", lastName: "S" },
    ]);
  });

  it("needs a name column, refuses duplicate columns and too many rows", () => {
    expect(readImportSheet([["Email"], ["a@b.co"]]).problem).toEqual({ kind: "noName" });
    expect(readImportSheet([["Name"], ["Ravi Kumar"]]).problem).toBeNull();
    expect(readImportSheet([["First name", "Last name", "Phone", "Mobile"]]).problem).toEqual({ kind: "duplicateColumn", title: "Mobile" });
    expect(readImportSheet([["Name"]]).problem).toEqual({ kind: "empty" });
    const many = [["Name"], ...Array.from({ length: MAX_IMPORT_ROWS + 1 }, (_, i) => [`M ${i}`])];
    expect(readImportSheet(many).problem).toEqual({ kind: "tooMany", rows: MAX_IMPORT_ROWS + 1 });
  });

  it("the template reads back without problems", () => {
    const sheet = readImportSheet(parseCsv(importTemplateCsv()));
    expect(sheet.problem).toBeNull();
    expect(sheet.ignoredColumns).toEqual([]);
    expect(sheet.rows).toHaveLength(2);
  });

  it("reads dates day-first or ISO, and rejects impossible ones", () => {
    expect(parseImportDate("17/05/1990")).toBe("1990-05-17");
    expect(parseImportDate("7-5-1990")).toBe("1990-05-07");
    expect(parseImportDate("1990/05/17")).toBe("1990-05-17");
    expect(parseImportDate("")).toBeNull();
    expect(parseImportDate("31/02/2026")).toBe("invalid");
    expect(parseImportDate("May 5")).toBe("invalid");
  });

  it("turns cells into text and splits full names", () => {
    expect(cellText(9876543210)).toBe("9876543210");
    expect(cellText(true)).toBe("");
    expect(cellText("  x ")).toBe("x");
    expect(splitFullName("Anil Kumar Rao")).toEqual({ firstName: "Anil Kumar", lastName: "Rao" });
    expect(splitFullName("Anand")).toEqual({ firstName: "Anand", lastName: "" });
  });

  it("only owners can bulk import", () => {
    expect(can("OWNER", "members.import")).toBe(true);
    for (const role of ["MANAGER", "FRONT_DESK", "TRAINER"] as const) expect(can(role, "members.import")).toBe(false);
  });
});
