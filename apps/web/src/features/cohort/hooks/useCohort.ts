import { useQuery } from "@tanstack/react-query";
import { fetchDemand, fetchHeatmap } from "../services/cohortApi";
import type { HeatBy } from "../schemas/types";

export const useHeatmap = (by: HeatBy) => useQuery({ queryKey: ["cohort-heatmap", by], queryFn: () => fetchHeatmap(by) });
export const useDemand = () => useQuery({ queryKey: ["cohort-demand"], queryFn: fetchDemand });
