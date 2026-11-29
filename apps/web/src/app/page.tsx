"use client";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { api, type Me } from "@/lib/api";
import { Loading } from "@/components/shared/Loader";

export default function Home() {
  const router = useRouter();
  const me = useQuery({ queryKey: ["me"], queryFn: () => api<Me>("/auth/me") });
  useEffect(() => {
    if (me.data) router.replace(me.data.user.role === "student" && !me.data.user.onboardingDone ? "/onboarding" : (me.data.user.role === "student" ? "/dashboard" : "/officer"));
    if (me.isError) router.replace("/login");
  }, [me.data, me.isError, router]);
  return <Loading />;
}
