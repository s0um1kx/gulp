import { defineConfig } from "cf/config";

export default defineConfig({
  worker: {
    name: "gulp",
    compatibilityDate: "2026-12-14",
    compatibilityFlags: ["nodejs_compat"],
    assets: {
      notFoundHandling: "single-page-application",
    },
    observability: {
      enabled: true,
      traces: {
        enabled: true,
      },
    },
    workersDev: true,
  },
});
