"use client";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ApiError, api } from "@/lib/api";
import { errorText } from "@/features/mock-interview/format";
import { useSession } from "@/features/mock-interview/hooks/useSession";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Loader } from "@/components/shared/Loader";
import { useToast } from "@/components/providers";
import { Notice, Skeleton } from "@/features/mock-interview/components/bits";
import { RoundSteps, nextHref } from "@/features/mock-interview/components/Steps";

export function SessionHubScreen() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const qc = useQueryClient();
  const toast = useToast();
  const q = useSession(id);
  const s = q.data;
  const refresh = () => qc.invalidateQueries({ queryKey: ["aimock"] });
  const resume = useMutation({ mutationFn: () => api(`/aimock/sessions/${id}/resume`, { body: {} }), onSuccess: refresh, onError: (e) => toast(errorText(e)) });
  const abandon = useMutation({
    mutationFn: () => api(`/aimock/sessions/${id}/abandon`, { body: {} }),
    onSuccess: () => {
      refresh();
      router.push("/student/practice");
    },
    onError: (e) => toast(errorText(e)),
  });

  if (q.error instanceof ApiError && q.error.status === 404) return <Notice tone="red" title="Interview not found">It may have been deleted. <Link className="underline" href="/student/practice">Back to AI Mock Interview</Link></Notice>;
  if (!s) return <Skeleton className="h-64" />;
  const busy = ["GENERATING_APTITUDE", "GENERATING_CODING_TEST", "EVALUATING", "INTERVIEW_COMPLETED"].includes(s.state);
  const over = ["ABANDONED", "EXPIRED"].includes(s.state);

  return (
    <div className="space-y-5">
      <div className="border-b pb-4">
        <Link href="/student/practice" className="text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline">AI Mock Interview</Link>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight">{s.config.role}</h1>
        <p className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-sm text-muted-foreground">
          <span className="capitalize">{s.config.difficulty}</span>
          <span className="metric">{s.config.language}</span>
          <span>Interviewer {s.persona.name}, {s.persona.title}</span>
        </p>
      </div>
      <Card>
        <CardContent className="space-y-4">
          <RoundSteps s={s} />
          {busy && <Loader compact title={s.state === "EVALUATING" || s.state === "INTERVIEW_COMPLETED" ? "Preparing your report" : "Preparing your questions"} sub="This runs on the server. You can leave this page; progress is saved." />}
          {s.state === "FAILED" && (
            <Notice tone="red" title="This step failed" action={<Button disabled={resume.isPending} onClick={() => resume.mutate()}>Retry</Button>}>{s.error ?? "Something went wrong."}</Notice>
          )}
          {s.state === "INTERRUPTED" && <Notice tone="amber" title="This attempt was interrupted" action={<Button disabled={resume.isPending} onClick={() => resume.mutate()}>Resume</Button>}>Timers keep running while an attempt is paused. Resume to carry on where you stopped.</Notice>}
          {over && <Notice tone="gray" title={s.state === "EXPIRED" ? "This attempt expired" : "This attempt was abandoned"}>Start a new mock interview from the dashboard.</Notice>}
          <div className="flex flex-wrap gap-2">
            {!over && s.state !== "FAILED" && s.state !== "INTERRUPTED" && (
              <Button asChild><Link href={nextHref(s)}>{s.next?.label ?? "Open"}</Link></Button>
            )}
            {s.active && !["EVALUATING", "INTERVIEW_COMPLETED"].includes(s.state) && (
              <Button variant="outline" disabled={abandon.isPending} onClick={() => confirm("Abandon this attempt? It cannot be reopened.") && abandon.mutate()}>Abandon attempt</Button>
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
