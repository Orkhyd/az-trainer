import { createContext, useContext } from "react";
import type { ConceptProgressItem, DashboardData, HealthResponse } from "../../../shared/types.ts";
import type { ViewId } from "./router.ts";

export interface AppContextValue {
  dashboard: DashboardData | null;
  dashboardError: string | null;
  refreshDashboard: () => Promise<void>;
  health: HealthResponse | null;
  conceptById: Map<string, ConceptProgressItem>;
  conceptTitle: (id: string) => string;
  navigate: (view: ViewId, params?: Record<string, string>) => void;
  pinRequired: boolean;
  logout: () => Promise<void>;
}

export const AppContext = createContext<AppContextValue | null>(null);

export function useApp(): AppContextValue {
  const value = useContext(AppContext);
  if (!value) {
    throw new Error("AppContext missing");
  }
  return value;
}
