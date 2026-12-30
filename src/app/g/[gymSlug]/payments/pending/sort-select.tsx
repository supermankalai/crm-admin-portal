"use client";

import { NativeSelect } from "@/components/ui/native-select";
import { DUES_SORTS, type DuesSort } from "@/domain/dues";

/** The sort menu sends its form as soon as it changes (no button to press). */
export function SortSelect({ value }: { value: DuesSort }) {
  return (
    <NativeSelect name="sort" defaultValue={value} aria-label="Sort" className="w-48" onChange={(e) => e.currentTarget.form?.requestSubmit()}>
      {(Object.keys(DUES_SORTS) as DuesSort[]).map((k) => (
        <option key={k} value={k}>
          {DUES_SORTS[k]}
        </option>
      ))}
    </NativeSelect>
  );
}
