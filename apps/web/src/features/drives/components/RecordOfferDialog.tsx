"use client";
import { useEffect, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { useToast } from "@/components/providers";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Input, Select } from "@/components/ui/input";
import { Field } from "@/components/wizard";
import type { ApplicantRow } from "../schemas/types";

const STATUS = [
  { value: "offered", label: "Offer made, waiting for the student" },
  { value: "accepted", label: "Accepted: the student is placed" },
  { value: "declined", label: "Declined by the student" },
] as const;

/** Records (or updates) the offer for one applicant. A student counts as Placed in Reports once the offer is accepted. */
export function RecordOfferDialog({ driveId, row, defaultCtc, onClose }: { driveId: string; row: ApplicantRow | null; defaultCtc: number | null; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [ctc, setCtc] = useState("");
  const [status, setStatus] = useState<(typeof STATUS)[number]["value"]>("offered");
  useEffect(() => {
    if (!row) return;
    setCtc(row.offer ? String(row.offer.ctcLpa) : defaultCtc != null ? String(defaultCtc) : "");
    setStatus(row.offer?.status ?? "offered");
  }, [row, defaultCtc]);

  const save = useMutation({
    mutationFn: () => api(`/applications/${row!.id}/offer`, { body: { ctcLpa: Number(ctc), status } }),
    onSuccess: () => {
      toast(status === "accepted" ? `${row!.student.name} is marked as placed` : "Offer saved", "success");
      qc.invalidateQueries({ queryKey: ["drive-apps", driveId] });
      qc.invalidateQueries({ queryKey: ["officer-reports"] });
      qc.invalidateQueries({ queryKey: ["officer-analytics"] });
      onClose();
    },
    onError: (e) => toast(e instanceof Error ? e.message : "Could not save the offer"),
  });
  const valid = ctc !== "" && Number(ctc) >= 0 && Number(ctc) <= 500;

  return (
    <Dialog open={row !== null} onOpenChange={(o) => !o && !save.isPending && onClose()}>
      {row && (
        <DialogContent title={row.offer ? "Update offer" : "Record offer"} description={`${row.student.name}. The package is shown in Reports once the offer is accepted.`}>
          <div className="space-y-3">
            <Field label="Package (LPA)">
              <Input type="number" min={0} max={500} step="0.1" value={ctc} onChange={(e) => setCtc(e.target.value)} placeholder="e.g. 12" autoFocus />
            </Field>
            <Field label="Status">
              <Select className="w-full" value={status} onChange={(e) => setStatus(e.target.value as typeof status)}>
                {STATUS.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <div className="mt-5 flex justify-end gap-2">
            <Button variant="outline" disabled={save.isPending} onClick={onClose}>
              Cancel
            </Button>
            <Button disabled={!valid || save.isPending} onClick={() => save.mutate()}>
              {save.isPending ? "Saving..." : "Save offer"}
            </Button>
          </div>
        </DialogContent>
      )}
    </Dialog>
  );
}
