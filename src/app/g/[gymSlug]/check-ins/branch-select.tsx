"use client";

import { NativeSelect } from "@/components/ui/native-select";

/** The branch menu sends its form as soon as it changes (no button to press). */
export function BranchSelect({ value, locations }: { value: string; locations: { id: string; name: string }[] }) {
  return (
    <NativeSelect name="loc" defaultValue={value} aria-label="Branch" className="w-44" onChange={(e) => e.currentTarget.form?.requestSubmit()}>
      <option value="">All branches</option>
      {locations.map((l) => (
        <option key={l.id} value={l.id}>
          {l.name}
        </option>
      ))}
    </NativeSelect>
  );
}
