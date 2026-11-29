import { api } from "@/lib/api";
import type { AssessmentResult, AssessmentTarget, Bundles, PreparedAssessment, StartedAssessment } from "../schemas/types";

export const fetchBundles = () => api<Bundles>("/me/assessments/bundles");
export const prepareAssessment = (target: AssessmentTarget) => api<PreparedAssessment>("/me/assessments/prepare", { body: target });
export const startAssessment = (id: string) => api<StartedAssessment>(`/me/assessments/${id}/start`, { body: {} });
export const reportViolation = (id: string, reason: string) => api(`/me/assessments/${id}/violation`, { body: { reason } });
export const submitAssessment = (id: string, answers: Array<number | null>) => api<AssessmentResult>(`/me/assessments/${id}/submit`, { body: { answers } });
