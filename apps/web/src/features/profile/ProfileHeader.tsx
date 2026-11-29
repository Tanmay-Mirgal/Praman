"use client";
import { Link2 } from "lucide-react";
import type { ProfileView } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/shared/PageHeader";
import { ShareProofDialog } from "./ShareProofDialog";
import { useShareProof } from "./hooks";

export function ProfileHeader({ profile }: { profile: ProfileView }) {
  const share = useShareProof();
  const { user } = profile;
  return (
    <PageHeader title={user.name} hint={[user.branch, user.gradYear ? `class of ${user.gradYear}` : null].filter(Boolean).join(" · ")}>
      <ShareProofDialog skills={profile.skills.filter((s) => s.status === "verified").map((s) => s.name)} />
      <Button onClick={() => share.mutate(undefined)} disabled={share.isPending}>
        <Link2 aria-hidden />
        {share.isPending ? "Creating link..." : "Copy proof link"}
      </Button>
    </PageHeader>
  );
}
