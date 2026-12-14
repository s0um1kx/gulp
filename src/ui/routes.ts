import { useCallback, useEffect, useState } from "react";
import type { VerdictTier } from "../core/types.ts";

export type AppTab = VerdictTier | "trash";

export type AppRoute =
  | { view: "landing" }
  | { view: "app"; tab: AppTab };

const VALID_TABS = new Set<AppTab>(["safe", "review", "keep", "trash"]);

export function parseRoute(pathname: string): AppRoute {
  const trimmed = pathname.replace(/\/+$/, "") || "/";
  if (trimmed === "/") return { view: "landing" };

  const segments = trimmed.split("/").filter(Boolean);
  if (segments[0] === "app") {
    const maybeTab = segments[1] as AppTab | undefined;
    const tab = maybeTab && VALID_TABS.has(maybeTab) ? maybeTab : "safe";
    return { view: "app", tab };
  }

  return { view: "landing" };
}

export function routeToPath(route: AppRoute): string {
  if (route.view === "landing") return "/";
  return route.tab === "safe" ? "/app" : `/app/${route.tab}`;
}

export function useAppRoute(): {
  route: AppRoute;
  navigate: (next: AppRoute, opts?: { replace?: boolean }) => void;
} {
  const [route, setRoute] = useState<AppRoute>(() =>
    typeof window !== "undefined" ? parseRoute(window.location.pathname) : { view: "landing" },
  );

  useEffect(() => {
    const onPopState = () => setRoute(parseRoute(window.location.pathname));
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  const navigate = useCallback((next: AppRoute, opts?: { replace?: boolean }) => {
    const nextPath = routeToPath(next);
    if (typeof window !== "undefined" && window.location.pathname !== nextPath) {
      if (opts?.replace) {
        window.history.replaceState(null, "", nextPath);
      } else {
        window.history.pushState(null, "", nextPath);
      }
    }
    setRoute(next);
  }, []);

  return { route, navigate };
}
