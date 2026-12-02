import "server-only";
import { OpenAIResponsesGateway } from "@/server/ai/quick/openai-responses-gateway";
import { SupabaseQuickAnalysisRunRepository } from "@/server/analysis/supabase-quick-analysis-run-repository";
import type { PendingRun } from "@/server/analysis/stranded-paid-runs";

/**
 * The same two steps the execute route takes for a run it has to start from
 * scratch: begin_quick_analysis consumes the entitlement and moves the run to
 * RUNNING, then a background response is opened and its id stored. From there
 * the RUNNING batch above owns the run — poll, completion email, ten-minute
 * refund — so the applicant gets the result without ever returning to the
 * checkout page.
 */
export async function startPendingAnalysis(run: Pick<PendingRun, "id" | "ownerUserId">) {
  const apiKey = process.env.OPENAI_API_KEY;
  const model = process.env.OPENAI_MODEL;
  if (!apiKey || !model) throw new Error("OPENAI_CONFIGURATION_MISSING");

  const repository = new SupabaseQuickAnalysisRunRepository(run.ownerUserId);
  let context;
  try {
    context = await repository.begin(run.id);
  } catch (error) {
    // begin_quick_analysis takes a row lock and requires status PENDING, so a
    // browser that got there first leaves a refusal here rather than a second
    // consumed entitlement. Same shape as ALREADY_DONE above: the work
    // happened, just not by us.
    if (error instanceof Error && error.message.startsWith("QUICK_ANALYSIS_BEGIN_FAILED:")) {
      return { analysisRunId: run.id, outcome: "START_REFUSED" as const, detail: error.message };
    }
    throw error;
  }

  if (context.request.contextResearch?.status === "pending") return { analysisRunId: run.id, outcome: "START_RECOVERED" as const };
  const responseId = await new OpenAIResponsesGateway({ apiKey, model }).startBackground(context.request, context.attemptCount);
  await repository.saveBackgroundResponse(context.analysisRunId, responseId);
  return { analysisRunId: run.id, outcome: "START_RECOVERED" as const };
}
