"use client";
import type { ProfileView } from "@/lib/api";
import { Select } from "@/components/ui/input";
import { TARGET_ROLES, useChangeTargetRole } from "./hooks";

export function TargetRoleSelect({ profile }: { profile: ProfileView }) {
  const change = useChangeTargetRole(profile);
  const current = profile.user.targetRole ?? "";
  // A custom role typed in onboarding stays selectable.
  const roles = current && !TARGET_ROLES.includes(current) ? [current, ...TARGET_ROLES] : TARGET_ROLES;
  return (
    <label className="inline-flex items-center gap-2 text-sm text-muted-foreground">
      Target role
      <Select value={current} disabled={change.isPending} onChange={(e) => change.mutate(e.target.value)} className="h-8 font-medium text-foreground" aria-label="Target role">
        {roles.map((r) => (
          <option key={r} value={r}>
            {r}
          </option>
        ))}
      </Select>
    </label>
  );
}
