import { useCallback, useEffect, useState } from "react";

export const VIEW_IDS = [
  "study",
  "calibration",
  "dashboard",
  "confusions",
  "mock",
  "settings",
] as const;
export type ViewId = (typeof VIEW_IDS)[number];

export interface Route {
  view: ViewId;
  params: Record<string, string>;
}

function isView(value: string): value is ViewId {
  return (VIEW_IDS as ReadonlyArray<string>).includes(value);
}

export function parseHash(hash: string): Route {
  const raw = hash.replace(/^#\/?/, "");
  const [path = "", query = ""] = raw.split("?");
  const view = isView(path) ? path : "study";
  const params: Record<string, string> = {};
  for (const [key, value] of new URLSearchParams(query)) {
    params[key] = value;
  }
  return { view, params };
}

export function buildHash(view: ViewId, params: Record<string, string> = {}): string {
  const query = new URLSearchParams(params).toString();
  return `#/${view}${query ? `?${query}` : ""}`;
}

export function useHashRoute(): [Route, (view: ViewId, params?: Record<string, string>) => void] {
  const [route, setRoute] = useState<Route>(() => parseHash(window.location.hash));
  useEffect(() => {
    const onChange = () => setRoute(parseHash(window.location.hash));
    window.addEventListener("hashchange", onChange);
    return () => window.removeEventListener("hashchange", onChange);
  }, []);
  const navigate = useCallback((view: ViewId, params: Record<string, string> = {}) => {
    const next = buildHash(view, params);
    if (window.location.hash !== next) {
      window.location.hash = next;
    } else {
      setRoute(parseHash(next));
    }
    window.scrollTo({ top: 0 });
  }, []);
  return [route, navigate];
}
