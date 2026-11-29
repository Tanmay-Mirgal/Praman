import Link from "next/link";
import { FileText } from "lucide-react";
import { API_URL, type ProfileView } from "@/lib/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState } from "@/components/shared/EmptyState";
import { fmtDay } from "@/components/wizard";
import { editStep } from "@/features/profile/hooks";

const kb = (n: number) => (n >= 1_048_576 ? `${(n / 1_048_576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const EXTRACTION = {
  ok: ["verified", "Text read"],
  empty: ["attention", "No text found"],
  failed: ["blocked", "Could not read"],
} as const;

export function ResumePanel({ resume }: { resume: ProfileView["resume"] }) {
  if (!resume) {
    return <EmptyState icon={FileText} title="No resume uploaded yet" description="Upload a PDF and Praman suggests skills and projects from it. Resume mentions alone never mark a skill Verified." action={{ label: "Upload your resume", href: editStep(2) }} />;
  }
  const [tone, label] = EXTRACTION[resume.extraction];
  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_18rem]">
      <iframe title="Resume preview" src={`${API_URL}/me/resume/file#view=FitH`} className="h-[34rem] w-full rounded-xl border bg-card" />
      <Card className="h-fit">
        <CardContent className="space-y-3 text-sm">
          <p className="break-words font-medium">{resume.filename}</p>
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-muted-foreground">
            <dt>Size</dt>
            <dd className="metric text-foreground">{kb(resume.size)}</dd>
            <dt>Uploaded</dt>
            <dd className="text-foreground">{fmtDay(resume.uploadedAt)}</dd>
            <dt>Reading</dt>
            <dd>
              <Badge variant={tone}>{label}</Badge>
            </dd>
          </dl>
          <div className="flex flex-wrap gap-2 pt-1">
            <Button asChild>
              <a href={`${API_URL}/me/resume/file?download=1`}>Download</a>
            </Button>
            <Button asChild variant="outline">
              <Link href={editStep(2)}>Replace</Link>
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
