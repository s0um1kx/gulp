import { bindings, defineConfig } from "cf/config";

export default defineConfig({
  worker: {
    name: "gulp",
    compatibilityDate: "2026-12-15",
    compatibilityFlags: ["nodejs_compat"],
    entrypoint: "./src/worker/index.ts",
    assets: {
      notFoundHandling: "single-page-application",
      runWorkerFirst: ["/api/*"],
    },
    observability: {
      enabled: true,
      traces: {
        enabled: true,
      },
    },
    workersDev: true,
    env: {
      ASSETS: bindings.assets(),
      DB: bindings.d1({ name: "gulp-db" }),
      THUMBS: bindings.r2({ name: "gulp-thumbs" }),
    },
  },
});
