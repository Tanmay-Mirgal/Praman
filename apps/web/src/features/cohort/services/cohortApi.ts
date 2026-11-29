import { api } from "@/lib/api";
import type { Demand, HeatBy, Heatmap, Intervention, Suggestion } from "../schemas/types";

export const fetchHeatmap = (by: HeatBy) => api<Heatmap>(`/officer/cohort/heatmap?by=${by}`);
export const fetchDemand = () => api<Demand>("/officer/demand");

export const fetchRecommendations = () => api<{ recommendations: Suggestion[] }>("/officer/interventions/recommendations");
export const fetchInterventions = () => api<{ interventions: Intervention[] }>("/officer/interventions");
export const planIntervention = (body: { skill: string; studentIds: string[]; plannedFor: string; note?: string }) => api<{ intervention: Intervention }>("/officer/interventions", { body });
export const completeIntervention = (id: string) => api<{ intervention: Intervention }>(`/officer/interventions/${id}/complete`, { body: {} });
