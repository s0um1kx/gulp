import { describe, expect, it } from "vitest";
import { parseRoute, routeToPath } from "./routes.ts";

describe("ui routes", () => {
  it("parses landing and app tab URLs", () => {
    expect(parseRoute("/")).toEqual({ view: "landing" });
    expect(parseRoute("/app")).toEqual({ view: "app", tab: "safe" });
    expect(parseRoute("/app/")).toEqual({ view: "app", tab: "safe" });
    expect(parseRoute("/app/canvas")).toEqual({ view: "app", tab: "canvas" });
    expect(parseRoute("/app/safe")).toEqual({ view: "app", tab: "safe" });
    expect(parseRoute("/app/review")).toEqual({ view: "app", tab: "review" });
    expect(parseRoute("/app/keep")).toEqual({ view: "app", tab: "keep" });
    expect(parseRoute("/app/trash")).toEqual({ view: "app", tab: "trash" });
    expect(parseRoute("/unknown")).toEqual({ view: "landing" });
  });

  it("serializes routes to clean paths", () => {
    expect(routeToPath({ view: "landing" })).toBe("/");
    expect(routeToPath({ view: "app", tab: "safe" })).toBe("/app");
    expect(routeToPath({ view: "app", tab: "canvas" })).toBe("/app/canvas");
    expect(routeToPath({ view: "app", tab: "review" })).toBe("/app/review");
    expect(routeToPath({ view: "app", tab: "trash" })).toBe("/app/trash");
  });
});
