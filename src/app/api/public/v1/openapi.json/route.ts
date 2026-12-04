import { z } from "zod";
import {
  getPublicService,
  publicDiscoveryCache,
  publicServicePath,
  publicServiceSchema,
} from "@/lib/public-service";

export function GET() {
  const { website } = getPublicService();
  return Response.json({
    openapi: "3.1.0",
    info: {
      title: "MOOA Resume Public Catalog",
      version: "1.0.0",
      description: "Public product descriptions and base prices. Purchase is available through the MOOA Resume website.",
    },
    servers: [{ url: website }],
    paths: {
      [publicServicePath]: {
        get: {
          operationId: "getMooaResumeService",
          summary: "Read the public MOOA Resume product catalog",
          security: [],
          responses: {
            "200": {
              description: "Public service and product information",
              content: { "application/json": { schema: z.toJSONSchema(publicServiceSchema) } },
            },
          },
        },
      },
    },
  }, { headers: publicDiscoveryCache });
}
