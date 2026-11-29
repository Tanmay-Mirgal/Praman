import { Input } from "@/components/ui/input";
import type { DriveFilterState } from "../hooks/useStudentDrives";

export function DriveFilters({ value, onChange }: { value: DriveFilterState; onChange: (v: DriveFilterState) => void }) {
  return (
    <div className="flex flex-wrap items-end gap-3" role="group" aria-label="Filter drives">
      <label className="text-sm">
        <span className="mb-1 block text-muted-foreground">Role or company</span>
        <Input value={value.role} onChange={(e) => onChange({ ...value, role: e.target.value })} placeholder="e.g. Backend" className="w-48" />
      </label>
      <label className="text-sm">
        <span className="mb-1 block text-muted-foreground">Min CTC (LPA)</span>
        <Input type="number" min={0} value={value.minCtc} onChange={(e) => onChange({ ...value, minCtc: e.target.value })} className="w-28" />
      </label>
      <label className="text-sm">
        <span className="mb-1 block text-muted-foreground">Sort by</span>
        <select value={value.sort} onChange={(e) => onChange({ ...value, sort: e.target.value as DriveFilterState["sort"] })} className="h-9 rounded-md border bg-background px-2 text-sm">
          <option value="deadline">Deadline</option>
          <option value="ctc">CTC</option>
        </select>
      </label>
    </div>
  );
}
