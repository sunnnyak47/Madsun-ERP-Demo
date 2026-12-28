"use client";
import { useStore } from "@/lib/store";
import { defaultFirmOf } from "@/lib/firms";
import { Field } from "@/components/ui";

/** Company selector used across PO → gate/GRN → issue/production →
 *  dispatch/challan. Defaults to the default company (or the originating
 *  document's company when the caller passes that value). */
export default function FirmSelect({ value, onChange, label = "Company / Firm" }: {
  value: string; onChange: (firmId: string) => void; label?: string;
}) {
  const { db } = useStore();
  const firms = db.firms.filter((f) => !f.deleted);
  const current = value || defaultFirmOf(db).id;
  if (firms.length <= 1)
    return (
      <Field label={label}>
        <input value={firms[0]?.name ?? "Madsun Factory ERP"} readOnly aria-readonly="true" />
      </Field>
    );
  return (
    <Field label={label}>
      <select value={current} onChange={(e) => onChange(e.target.value)}>
        {firms.map((f) => (
          <option key={f.id} value={f.id}>{f.name}{f.isDefault ? " (default)" : ""}</option>
        ))}
      </select>
    </Field>
  );
}
