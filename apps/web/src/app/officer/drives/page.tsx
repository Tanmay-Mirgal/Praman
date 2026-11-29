"use client";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { api, type DriveCard } from "@/lib/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/shared/EmptyState";
import { Loading } from "@/components/shared/Loader";
import { PageHeader } from "@/components/shared/PageHeader";
import { Table, Td, Th } from "@/components/ui/table";
import { fmtDay } from "@/components/wizard";

export default function OfficerDrives() {
  const q = useQuery({ queryKey: ["officer-drives"], queryFn: () => api<{ drives: Array<DriveCard & { applications: number; shortlisted: number }> }>("/drives") });
  return (
    <>
      <PageHeader title="Drives" hint="Paste a job description, review the suggested requirements, publish.">
        <Button asChild>
          <Link href="/officer/drives/new">Create a drive</Link>
        </Button>
      </PageHeader>
      {q.isLoading && <Loading />}
      {q.data && q.data.drives.length === 0 && <EmptyState compact title="No drives yet. Create your first drive." />}
      {q.data && q.data.drives.length > 0 && (
        <Table>
          <thead>
            <tr>
              <Th>Company</Th>
              <Th>Role</Th>
              <Th>Deadline</Th>
              <Th>Status</Th>
              <Th>Applications</Th>
              <Th />
            </tr>
          </thead>
          <tbody>
            {q.data.drives.map((d) => (
              <tr key={d.id}>
                <Td>{d.company}</Td>
                <Td>{d.roleTitle}</Td>
                <Td>{fmtDay(d.deadline)}</Td>
                <Td>
                  <Badge variant={d.status === "published" ? "verified" : "unverified"}>{d.status === "published" ? "Published" : "Draft"}</Badge>
                </Td>
                <Td>
                  {d.applications} ({d.shortlisted} shortlisted)
                </Td>
                <Td>
                  <Button asChild variant="outline">
                    <Link href={`/officer/drives/${d.id}`}>Open</Link>
                  </Button>
                </Td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
    </>
  );
}
