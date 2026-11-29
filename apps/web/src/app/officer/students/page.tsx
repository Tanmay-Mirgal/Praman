"use client";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/shared/EmptyState";
import { Loading } from "@/components/shared/Loader";
import { PageHeader } from "@/components/shared/PageHeader";
import { Table, Td, Th } from "@/components/ui/table";

interface Row {
  id: string;
  name: string;
  branch: string | null;
  gradYear: number | null;
  targetRole: string | null;
  onboardingDone: boolean;
  skills: number;
  projects: number;
  roadmap: { done: number; total: number } | null;
  academics: { entered: { cgpa: number | null; backlogs: number | null }; confirmed: { cgpa: number | null; backlogs: number | null } | null };
  isSynthetic: boolean;
}

export default function OfficerStudents() {
  const q = useQuery({ queryKey: ["officer-students"], queryFn: () => api<{ students: Row[] }>("/officer/students") });
  return (
    <>
      <PageHeader title="Students" hint="Only students at your college. Confirm academic records so eligibility checks can use them." />
      {q.isLoading && <Loading />}
      {q.data && q.data.students.length === 0 && <EmptyState compact title="No students have signed up yet." />}
      {q.data && q.data.students.length > 0 && (
        <Table>
          <thead>
            <tr>
              <Th>Student</Th>
              <Th>Target role</Th>
              <Th>Profile</Th>
              <Th>Roadmap</Th>
              <Th>Academics</Th>
              <Th />
            </tr>
          </thead>
          <tbody>
            {q.data.students.map((s) => (
              <tr key={s.id}>
                <Td>
                  {s.name} {s.isSynthetic && <Badge>Demo record</Badge>}
                  <span className="block text-xs text-claim">{[s.branch, s.gradYear].filter(Boolean).join(" · ")}</span>
                </Td>
                <Td>{s.targetRole ?? "-"}</Td>
                <Td>{s.onboardingDone ? `${s.skills} skills, ${s.projects} projects` : <Badge variant="attention">Onboarding incomplete</Badge>}</Td>
                <Td>{s.roadmap ? `${s.roadmap.done}/${s.roadmap.total} tasks` : "-"}</Td>
                <Td>{s.academics.confirmed ? <Badge variant="verified">Confirmed</Badge> : s.academics.entered.cgpa != null ? <Badge variant="attention">Entered, unconfirmed</Badge> : <Badge>None</Badge>}</Td>
                <Td>
                  <Button asChild variant="outline">
                    <Link href={`/officer/students/${s.id}`}>Open</Link>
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
