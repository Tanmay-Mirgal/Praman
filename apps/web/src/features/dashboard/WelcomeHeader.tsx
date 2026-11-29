import Link from "next/link";
import { ArrowRight } from "lucide-react";
import type { ProfileView } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/shared/PageHeader";
import { TargetRoleSelect } from "@/features/profile/TargetRoleSelect";

const greeting = () => {
  const h = new Date().getHours();
  return h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
};

export function WelcomeHeader({ profile }: { profile: ProfileView }) {
  const next = profile.readiness.next;
  return (
    <PageHeader title={`${greeting()}, ${profile.user.name.split(" ")[0]}`} eyebrow={<TargetRoleSelect profile={profile} />}>
      <Button asChild variant="outline">
        <Link href={next ? `/student/skills?skill=${encodeURIComponent(next)}` : "/student/skills"}>
          {next ? `Quick start: ${next} test` : "Take a skill test"}
          <ArrowRight aria-hidden />
        </Link>
      </Button>
    </PageHeader>
  );
}
