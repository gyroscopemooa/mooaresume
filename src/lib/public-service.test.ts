import { afterEach, describe, expect, it, vi } from "vitest";
import { GET as getCatalog } from "@/app/api/public/v1/service/route";
import { GET as getOpenApi } from "@/app/api/public/v1/openapi.json/route";
import { GET as getLlms } from "@/app/llms.txt/route";
import { publicServicePath, publicServiceSchema } from "./public-service";
import { QUICK_BASE_PRICE_KRW, PRO_BASE_PRICE_KRW, FINAL_BASE_PRICE_KRW } from "@/domain/usage-entitlement";

afterEach(() => vi.unstubAllEnvs());

describe("public service discovery", () => {
  it("publishes only the product data and tracks the FINAL entry flag", async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://mooaresume.com/");
    vi.stubEnv("NEXT_PUBLIC_ENABLE_FINAL", "false");

    const response = getCatalog();
    const body: unknown = await response.json();
    const catalog = publicServiceSchema.strict().parse(body);

    expect(response.headers.get("cache-control")).toBe("public, max-age=300");
    expect(response.headers.has("set-cookie")).toBe(false);
    expect(catalog.website).toBe("https://mooaresume.com");
    expect(catalog.products.map(({ basePriceKrw }) => basePriceKrw)).toEqual([
      QUICK_BASE_PRICE_KRW, PRO_BASE_PRICE_KRW, FINAL_BASE_PRICE_KRW,
    ]);
    expect(catalog.products.find(({ tier }) => tier === "FINAL")?.entryEnabled).toBe(false);

    vi.stubEnv("NEXT_PUBLIC_ENABLE_FINAL", "true");
    const enabled = publicServiceSchema.parse(await getCatalog().json());
    expect(enabled.products.find(({ tier }) => tier === "FINAL")?.entryEnabled).toBe(true);
  });

  it("advertises only the unauthenticated read operation", async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://mooaresume.com");
    const spec = await getOpenApi().json();
    expect(Object.keys(spec.paths)).toEqual([publicServicePath]);
    expect(Object.keys(spec.paths[publicServicePath])).toEqual(["get"]);
    expect(spec.paths[publicServicePath].get.security).toEqual([]);
    expect(spec.paths[publicServicePath].get.responses["200"].content["application/json"].schema.required)
      .toContain("products");

    const index = getLlms();
    expect(index.headers.get("content-type")).toBe("text/plain; charset=utf-8");
    expect(await index.text()).toContain(`https://mooaresume.com${publicServicePath}`);
  });
});
