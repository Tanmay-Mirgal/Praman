import { api } from "@/lib/api";
import type { CompanyFit } from "../schemas/types";

export const fetchTargets = () => api<{ companies: CompanyFit[] }>("/me/targets");
