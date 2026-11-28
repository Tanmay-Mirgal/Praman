"use client";
import { useQuery } from "@tanstack/react-query";
import { API_URL, api } from "@/lib/api";
import { Button, Card, CardContent, CardHeader, CardTitle, Empty, Loading, Table, Td, Th } from "@/components/ui/primitives";

interface Report {
  title: string;
  branches: Array<{ batch: number; branch: string; total: number; placed: number; higherStudies: number; mean: number | null; median: number | null; max: number | null }>;
  drives: Array<{ company: string; role: string; date: string; applied: number; shortlisted: number; offered: number }>;
}

const n = (v: number | null) => (v === null ? "-" : v.toFixed(1));

export default function ReportsPage() {
  const q = useQuery({ queryKey: ["report"], queryFn: () => api<Report>("/reports/accreditation") });

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>Accreditation export</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <p className="text-claim">
            One click builds the placement numbers an accreditation visit asks for: branch-wise outcomes with salary statistics, drive-wise funnel and higher studies.
            Figures come straight from the hiring pipeline, so there is no spreadsheet to maintain. Each export is recorded in the audit log.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button asChild>
              <a href={`${API_URL}/reports/accreditation?format=pdf`}>Download PDF</a>
            </Button>
            <Button asChild variant="outline">
              <a href={`${API_URL}/reports/accreditation?format=xlsx`}>Download Excel</a>
            </Button>
          </div>
        </CardContent>
      </Card>

      {q.isLoading && <Loading />}
      {q.data && (
        <>
          <Card>
            <CardHeader>
              <CardTitle>Branch-wise outcomes</CardTitle>
            </CardHeader>
            <CardContent>
              {q.data.branches.length === 0 ? (
                <Empty>No outcome data yet. Offers appear here once students move through a drive pipeline.</Empty>
              ) : (
                <Table>
                  <thead>
                    <tr>
                      <Th>Batch</Th>
                      <Th>Branch</Th>
                      <Th>Students</Th>
                      <Th>Placed</Th>
                      <Th>Higher studies</Th>
                      <Th>Mean CTC</Th>
                      <Th>Median</Th>
                      <Th>Max</Th>
                    </tr>
                  </thead>
                  <tbody>
                    {q.data.branches.map((b) => (
                      <tr key={`${b.batch}-${b.branch}`}>
                        <Td>{b.batch}</Td>
                        <Td>{b.branch}</Td>
                        <Td>{b.total}</Td>
                        <Td>{b.placed}</Td>
                        <Td>{b.higherStudies}</Td>
                        <Td>{n(b.mean)}</Td>
                        <Td>{n(b.median)}</Td>
                        <Td>{n(b.max)}</Td>
                      </tr>
                    ))}
                  </tbody>
                </Table>
              )}
              <p className="mt-2 text-xs text-claim">CTC in LPA. Synthetic data.</p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Drive-wise funnel</CardTitle>
            </CardHeader>
            <CardContent>
              {q.data.drives.length === 0 ? (
                <Empty>No drives yet.</Empty>
              ) : (
                <Table>
                  <thead>
                    <tr>
                      <Th>Company</Th>
                      <Th>Role</Th>
                      <Th>Date</Th>
                      <Th>Applied</Th>
                      <Th>Shortlisted</Th>
                      <Th>Offered</Th>
                    </tr>
                  </thead>
                  <tbody>
                    {q.data.drives.map((d) => (
                      <tr key={d.company + d.date}>
                        <Td>{d.company}</Td>
                        <Td>{d.role}</Td>
                        <Td>{d.date}</Td>
                        <Td>{d.applied}</Td>
                        <Td>{d.shortlisted}</Td>
                        <Td>{d.offered}</Td>
                      </tr>
                    ))}
                  </tbody>
                </Table>
              )}
            </CardContent>
          </Card>
        </>
      )}
    </>
  );
}
