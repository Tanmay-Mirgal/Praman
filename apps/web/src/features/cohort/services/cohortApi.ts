import { api } from "@/lib/api";
import type { Demand, HeatBy, Heatmap } from "../schemas/types";

export const fetchHeatmap = (by: HeatBy) => api<Heatmap>(`/officer/cohort/heatmap?by=${by}`);
export const fetchDemand = () => api<Demand>("/officer/demand");
