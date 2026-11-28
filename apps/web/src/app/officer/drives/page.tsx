"use client";
import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { fmtDate } from "@/lib/utils";
import { useToast } from "@/components/providers";
import { Button, Card, CardContent, CardHeader, CardTitle, Empty, Input, Loading, Table, Td, Th } from "@/components/ui/primitives";

interface Drive {
  _id: string;
  company: string;
  roleTitle: string;
  date: string;
}

export default function OfficerDrives() {
  const qc = useQueryClient();
  const toast = useToast();
  const [company, setCompany] = useState("");
  const [roleTitle, setRoleTitle] = useState("");
  const [date, setDate] = useState("");
  const q = useQuery({ queryKey: ["drives"], queryFn: () => api<{ drives: Drive[] }>("/drives") });
  const create = useMutation({
    mutationFn: () => api("/drives", { body: { company, roleTitle, date } }),
    onSuccess: () => {
      setCompany("");
      setRoleTitle("");
      toast("Drive created", "success");
      qc.invalidateQueries({ queryKey: ["drives"] });
    },
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    create.mutate();
  };

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>Create drive</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={submit} className="flex flex-wrap gap-2">
            <Input className="w-48" placeholder="Company" value={company} onChange={(e) => setCompany(e.target.value)} required />
            <Input className="w-48" placeholder="Role title" value={roleTitle} onChange={(e) => setRoleTitle(e.target.value)} required />
            <Input className="w-44" type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
            <Button type="submit" disabled={create.isPending}>
              Create
            </Button>
          </form>
          <p className="mt-2 text-xs text-slate-500">A drive on the same date as an existing one is rejected (409). New drives use the active rule set.</p>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Drives</CardTitle>
        </CardHeader>
        <CardContent>
          {q.isLoading && <Loading />}
          {q.data?.drives.length === 0 && <Empty>No drives yet.</Empty>}
          {q.data && q.data.drives.length > 0 && (
            <Table>
              <thead>
                <tr>
                  <Th>Company</Th>
                  <Th>Role</Th>
                  <Th>Date</Th>
                </tr>
              </thead>
              <tbody>
                {q.data.drives.map((d) => (
                  <tr key={d._id}>
                    <Td>{d.company}</Td>
                    <Td>{d.roleTitle}</Td>
                    <Td>{fmtDate(d.date)}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </CardContent>
      </Card>
    </>
  );
}
