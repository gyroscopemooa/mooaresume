import { externalOrdersEnabled } from "@/server/external-orders/service";
import { submissionsEnabled } from "@/server/external-orders/submissions";
import { SubmissionConsole } from "./submission-console";

export const dynamic = "force-dynamic";

export default function ExternalSubmissionsPage() {
  return <SubmissionConsole enabled={submissionsEnabled()} engineEnabled={externalOrdersEnabled()} />;
}
