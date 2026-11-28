import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

export const fmtDate = (d?: string | null): string => (d ? new Date(d).toISOString().slice(0, 10) : "-");
