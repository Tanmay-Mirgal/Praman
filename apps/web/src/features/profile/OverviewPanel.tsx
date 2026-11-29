import Link from "next/link";
import { FolderGit2, Trophy } from "lucide-react";
import type { ProfileView } from "@/lib/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/shared/EmptyState";
import { ReadinessCard } from "@/features/skills/components/ReadinessCard";
import { editStep } from "./hooks";

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-4 border-b border-border/60 py-2 last:border-0">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 truncate text-right font-medium">{children ?? "-"}</dd>
    </div>
  );
}

export function OverviewPanel({ profile: p }: { profile: ProfileView }) {
  const u = p.user;
  return (
    <div className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader className="flex-row items-center justify-between">
            <CardTitle>Personal details</CardTitle>
            <Button asChild variant="link" size="sm">
              <Link href={editStep(1)}>Edit</Link>
            </Button>
          </CardHeader>
          <CardContent>
            <dl className="text-sm">
              <Row label="Name">{u.name}</Row>
              <Row label="College email">{u.collegeEmail ?? u.email}</Row>
              <Row label="Branch">{u.branch}</Row>
              <Row label="Graduation year">{u.gradYear}</Row>
              <Row label="Target role">{u.targetRole}</Row>
              <Row label="GitHub">{u.githubLogin ? `@${u.githubLogin}` : "Not connected"}</Row>
            </dl>
          </CardContent>
        </Card>
        <ReadinessCard profile={p} />
      </div>

      <Card>
        <CardHeader className="flex-row items-center justify-between">
          <CardTitle>Projects and GitHub repositories</CardTitle>
          <Button asChild variant="link" size="sm">
            <Link href={editStep(4)}>Edit</Link>
          </Button>
        </CardHeader>
        <CardContent>
          {p.projects.length === 0 ? (
            <EmptyState compact icon={FolderGit2} title="No projects yet" description="A project that uses a skill is the strongest proof short of a test. Add what you personally built." action={{ label: "Add a project", href: editStep(4) }} className="border-0 bg-transparent p-0" />
          ) : (
            <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {p.projects.map((pr) => (
                <li key={pr.id} className="flex flex-col rounded-lg border p-3 text-sm">
                  <p className="font-medium">
                    {pr.title} {pr.repo && <Badge className="ml-1">GitHub</Badge>}
                  </p>
                  <p className="mt-1 line-clamp-3 text-muted-foreground">{pr.contribution || pr.description || "Add what you personally did."}</p>
                  {pr.skills.length > 0 && (
                    <p className="mt-2 flex flex-wrap gap-1">
                      {pr.skills.map((s) => (
                        <Badge key={s} variant="progress">
                          {s}
                        </Badge>
                      ))}
                    </p>
                  )}
                  {(pr.repo || pr.link) && (
                    <a className="mt-auto block truncate pt-2 text-xs text-primary underline" href={pr.repo ? pr.repo.url : pr.link} target="_blank" rel="noreferrer">
                      {pr.repo ? pr.repo.fullName : pr.link}
                    </a>
                  )}
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex-row items-center justify-between">
          <CardTitle>Achievements</CardTitle>
          <Button asChild variant="link" size="sm">
            <Link href={editStep(5)}>Edit</Link>
          </Button>
        </CardHeader>
        <CardContent>
          {p.achievements.length === 0 ? (
            <EmptyState compact icon={Trophy} title="No achievements yet" description="Hackathons, certifications and awards show recruiters what you have finished." action={{ label: "Add an achievement", href: editStep(5) }} className="border-0 bg-transparent p-0" />
          ) : (
            <ul className="grid gap-2 md:grid-cols-2">
              {p.achievements.map((a) => (
                <li key={a.id} className="rounded-lg border p-3 text-sm">
                  <b>{a.title}</b> <Badge>{a.kind}</Badge>
                  <p className="text-xs text-muted-foreground">{[a.organization, a.date].filter(Boolean).join(" · ")}</p>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
