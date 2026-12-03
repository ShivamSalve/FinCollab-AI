import { z } from "zod";

export const agentNameSchema = z.enum([
  "fundamental",
  "technical",
  "macro",
  "sentiment",
]);

export const metricSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  value: z.number().finite(),
  source: z.enum(["yahoo", "computed", "rag"]),
});

export const claimSchema = z.object({
  text: z.string().min(1),
  evidence_id: z.string().min(1),
});

export const specialistOutputSchema = z.object({
  agent: agentNameSchema,
  verdict: z.enum(["BUY", "HOLD", "SELL"]),
  confidence: z.number().min(0).max(1),
  key_metrics: z.array(metricSchema),
  claims: z.array(claimSchema),
  risks: z.array(z.string()),
}).strict();

export const coordinatorPlanSchema = z.object({
  tickers: z.array(z.string().regex(/^[A-Z0-9.^-]{1,15}$/)).min(1).refine(
    (tickers) => new Set(tickers).size === tickers.length,
    "tickers must be unique",
  ),
  horizon: z.enum(["short", "medium", "long"]),
  goal: z.string().min(1),
  subtasks: z.array(z.object({
    agent: agentNameSchema,
    ticker: z.string().min(1),
  })).min(1),
}).strict().superRefine((plan, context) => {
  for (const ticker of plan.tickers) {
    for (const agent of agentNameSchema.options) {
      if (!plan.subtasks.some((task) => task.ticker === ticker && task.agent === agent)) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Missing ${agent} subtask for ${ticker}`,
          path: ["subtasks"],
        });
      }
    }
  }
});

export type AgentName = z.infer<typeof agentNameSchema>;
export type SpecialistOutput = z.infer<typeof specialistOutputSchema>;
export type CoordinatorPlan = z.infer<typeof coordinatorPlanSchema>;
export type MetricEvidence = {
  id: string;
  kind: "metric";
  name: string;
  value: number;
  source: "yahoo" | "computed" | "rag";
};
export type ChunkEvidence = {
  id: string;
  kind: "chunk";
  filingDate?: string;
  text?: string;
};
export type Evidence = MetricEvidence | ChunkEvidence;

export type CitationGatedOutput = SpecialistOutput & {
  citationCoverage: number;
  droppedClaims: number;
};

export function gateCitations(
  output: SpecialistOutput,
  suppliedEvidence: readonly Evidence[],
): CitationGatedOutput {
  const allowedIds = new Set(suppliedEvidence.map((item) => item.id));
  const evidenceById = new Map(suppliedEvidence.map((item) => [item.id, item]));
  const claims = output.claims.filter((claim) => allowedIds.has(claim.evidence_id));
  const key_metrics = output.key_metrics.flatMap((metric) => {
    const evidence = evidenceById.get(metric.id);
    if (!evidence || evidence.kind !== "metric") return [];
    return [{
      id: evidence.id,
      name: evidence.name,
      value: evidence.value,
      source: evidence.source,
    }];
  });
  const suppliedClaims = output.claims.length;

  return {
    ...output,
    claims,
    key_metrics,
    citationCoverage: suppliedClaims === 0 ? 1 : claims.length / suppliedClaims,
    droppedClaims: suppliedClaims - claims.length,
  };
}
