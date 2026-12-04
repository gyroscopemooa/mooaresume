import { getPublicService, publicDiscoveryCache } from "@/lib/public-service";

export function GET() {
  return Response.json(getPublicService(), { headers: publicDiscoveryCache });
}
