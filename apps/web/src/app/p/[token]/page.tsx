"use client";
import { useParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/shared/EmptyState";
import { Loading } from "@/components/shared/Loader";

interface Proof {
  name: string;
  college: string | null;
  branch: string | null;
  gradYear: number | null;
  targetRole: string | null;
  readiness: { percent: number; verified: number; total: number };
  verifiedSkills: Array<{ name: string; category: string; proof: Array<{ type: string; label: string }> }>;
  unverifiedCount: number | null;
  expiresAt: string;
}

export default function PublicProof() {
  const { token } = useParams<{ token: string }>();
  const q = useQuery({ queryKey: ["public-proof", token], queryFn: () => api<Proof>(`/public/profile/${token}`), retry: false });
  return (
    <main className="mx-auto max-w-2xl space-y-4 p-6">
      {q.isLoading && <Loading />}
      {q.isError && <EmptyState compact title="This proof link is invalid, has expired or was turned off. Ask the student for a new one." />}
      {q.data && (
        <>
          <header>
            <p className="text-xs uppercase tracking-wide text-claim">Proof-backed skill profile</p>
            <h1 className="text-3xl font-semibold">{q.data.name}</h1>
            <p className="text-sm text-claim">
              {[q.data.college, q.data.branch, q.data.gradYear && `class of ${q.data.gradYear}`].filter(Boolean).join(" · ")}
            </p>
          </header>
          <Card className="p-5">
            <div className="flex items-baseline justify-between">
              <span className="font-medium">{q.data.targetRole} readiness</span>
              <b className="text-2xl">{q.data.readiness.percent}%</b>
            </div>
            <div className="mt-2 h-2 rounded-full bg-line">
              <div className="h-2 rounded-full bg-seal" style={{ width: `${q.data.readiness.percent}%` }} />
            </div>
            <p className="mt-1 text-xs text-claim">
              {q.data.readiness.verified} of {q.data.readiness.total} core skills verified.
            </p>
          </Card>
          <Card className="p-5">
            <h2 className="text-base font-semibold">Verified skills</h2>
            {q.data.verifiedSkills.length === 0 ? (
              <p className="mt-2 text-sm text-claim">No skill is verified yet.</p>
            ) : (
              <ul className="mt-3 space-y-3 text-sm">
                {q.data.verifiedSkills.map((s) => (
                  <li key={s.name} className="rounded-lg border border-line p-3">
                    <p className="font-medium">
                      {s.name} <Badge variant="verified">Verified</Badge>
                    </p>
                    <ul className="mt-1 list-disc pl-5 text-xs text-claim">
                      {s.proof.map((x, i) => (
                        <li key={i}>
                          {x.type}: {x.label}
                        </li>
                      ))}
                    </ul>
                  </li>
                ))}
              </ul>
            )}
            <p className="mt-4 text-xs text-claim">
              Only verified skills are shown{q.data.unverifiedCount === null ? ", chosen by the student" : `. ${q.data.unverifiedCount} other claimed skill(s) are hidden because nothing proves them yet`}. Link valid until{" "}
              {new Date(q.data.expiresAt).toLocaleDateString()}.
            </p>
          </Card>
        </>
      )}
    </main>
  );
}
