"use client";
import { Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { AcademicsPanel } from "@/features/profile/AcademicsPanel";
import { useProfile } from "@/features/profile/hooks";
import { OverviewPanel } from "@/features/profile/OverviewPanel";
import { ProfileHeader } from "@/features/profile/ProfileHeader";
import { ResumePanel } from "@/features/resume/ResumePanel";
import { SkillMatrix } from "@/features/skills/components/SkillMatrix";

const TABS = ["overview", "academics", "skills", "resume"] as const;
type Tab = (typeof TABS)[number];

function ProfileScreen() {
  const profile = useProfile();
  const router = useRouter();
  const param = useSearchParams().get("tab");
  const tab: Tab = TABS.includes(param as Tab) ? (param as Tab) : "overview";

  if (!profile.data) return <Skeleton className="h-64" aria-busy />;
  const p = profile.data;
  return (
    <>
      <ProfileHeader profile={p} />
      <Tabs value={tab} onValueChange={(v) => router.replace(`/profile?tab=${v}`, { scroll: false })}>
        <TabsList>
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="academics">Academics</TabsTrigger>
          <TabsTrigger value="skills">Skills</TabsTrigger>
          <TabsTrigger value="resume">Resume</TabsTrigger>
        </TabsList>
        <TabsContent value="overview">
          <OverviewPanel profile={p} />
        </TabsContent>
        <TabsContent value="academics">
          <AcademicsPanel academics={p.user.academics} />
        </TabsContent>
        <TabsContent value="skills">
          <SkillMatrix skills={p.skills} />
        </TabsContent>
        <TabsContent value="resume">
          <ResumePanel resume={p.resume} />
        </TabsContent>
      </Tabs>
    </>
  );
}

export default function ProfilePage() {
  return (
    <Suspense fallback={<Skeleton className="h-64" />}>
      <ProfileScreen />
    </Suspense>
  );
}
