import { coordinatorPlanSchema, gateCitations, specialistOutputSchema } from "@fincollab/agents";
import type { AgentName, CitationGatedOutput, CoordinatorPlan, Evidence, SpecialistOutput } from "@fincollab/agents";
import { arbitrate } from "@fincollab/supervisor";
import type { ArbitrationResult, RiskProfile } from "@fincollab/supervisor";

export type PipelineProfile = RiskProfile & {
  goals?: string;
};

export type PipelineContext = {
  ticker: string;
  asOf: string;
  market: Record<string, number>;
  evidence: Evidence[];
  fundamentalSource?: "sec-filings" | "yahoo";
  vix?: number;
  annualizedVolatility?: number;
  currentPortfolioExposure?: number;
  currentSectorExposure?: number;
  sector?: string;
  sentimentSnapshots: Array<{ timestamp: string; headline: string; id: string }>;
};

export type PipelineDependencies = {
  coordinate: (query: string, profile: PipelineProfile, asOf: string) => Promise<unknown>;
  fetchContext: (
    ticker: string,
    asOf: string,
    policy: { historical: boolean; allowYahooFundamentals: boolean },
  ) => Promise<PipelineContext>;
  retrieveEvidence: (ticker: string, asOf: string, noRag: boolean) => Promise<Evidence[]>;
  runSpecialist: (agent: AgentName, input: {
    plan: CoordinatorPlan;
    context: PipelineContext;
    evidence: Evidence[];
  }) => Promise<unknown>;
  writeRationale: (input: {
    decision: ArbitrationResult;
    opinions: Partial<Record<AgentName, SpecialistOutput>>;
    ticker: string;
    asOf: string;
  }) => Promise<string>;
  recordPaperDecision: (decision: {
    ticker: string;
    asOf: string;
    decision: ArbitrationResult;
    opinions: Partial<Record<AgentName, SpecialistOutput>>;
    rationale: string;
  }) => Promise<void>;
  trace: (event: Record<string, unknown>) => Promise<void>;
};

export type PipelineOptions = {
  noRag?: boolean;
  uniformWeights?: boolean;
  retries?: number;
};

const specialistNames: AgentName[] = ["fundamental", "technical", "macro", "sentiment"];

async function callValidatedAgent(
  agent: AgentName,
  input: Parameters<PipelineDependencies["runSpecialist"]>[1],
  runSpecialist: PipelineDependencies["runSpecialist"],
  retries: number,
  trace: PipelineDependencies["trace"],
): Promise<{ output?: CitationGatedOutput; error?: string; attempts: number }> {
  let lastError = "Agent did not return valid output";

  for (let attempt = 1; attempt <= retries + 1; attempt++) {
    let gated: CitationGatedOutput;
    try {
      const raw = await runSpecialist(agent, input);
      const parsed = specialistOutputSchema.parse(raw);
      if (parsed.agent !== agent) throw new Error(`Expected ${agent} output, received ${parsed.agent}`);
      gated = gateCitations(parsed, input.evidence);
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
      await trace({ type: "agent.retry", agent, attempt, error: lastError });
      continue;
    }
    await trace({ type: "agent.completed", agent, attempt, output: gated });
    return { output: gated, attempts: attempt };
  }

  await trace({ type: "agent.failed", agent, attempts: retries + 1, error: lastError });
  return { error: lastError, attempts: retries + 1 };
}

export async function runPipeline(
  query: string,
  profile: PipelineProfile,
  asOf: string,
  dependencies: PipelineDependencies,
  options: PipelineOptions = {},
) {
  const parsedAsOf = new Date(`${asOf}T00:00:00.000Z`);
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(asOf)
    || Number.isNaN(parsedAsOf.getTime())
    || parsedAsOf.toISOString().slice(0, 10) !== asOf
  ) {
    throw new Error("asOf must be a valid YYYY-MM-DD date");
  }
  const historicalRun = asOf < new Date().toISOString().slice(0, 10);
  const plan = coordinatorPlanSchema.parse(await dependencies.coordinate(query, profile, asOf));
  await dependencies.trace({ type: "pipeline.planned", plan, asOf });

  const tickerResults = await Promise.all(plan.tickers.map(async (ticker) => {
    const context = await dependencies.fetchContext(ticker, asOf, {
      historical: historicalRun,
      allowYahooFundamentals: !historicalRun,
    });
    if (historicalRun && context.fundamentalSource === "yahoo") {
      throw new Error("Historical runs must not use current Yahoo Finance fundamentals");
    }

    const retrieved = options.noRag
      ? []
      : await dependencies.retrieveEvidence(ticker, asOf, false);
    const evidence = [...context.evidence, ...retrieved].filter(
      (item) => item.kind === "metric" || !item.filingDate || item.filingDate <= asOf,
    );
    const filteredContext = {
      ...context,
      ticker,
      asOf,
      evidence,
      sentimentSnapshots: context.sentimentSnapshots.filter(
        (item) => item.timestamp.slice(0, 10) <= asOf,
      ),
    };
    const plannedAgents = specialistNames.filter((agent) => plan.subtasks.some(
      (task) => task.agent === agent && task.ticker === ticker,
    ));
    const availableAgents = plannedAgents.filter(
      (agent) => agent !== "sentiment" || !historicalRun || filteredContext.sentimentSnapshots.length > 0,
    );

    const specialistResults = await Promise.all(availableAgents.map(async (agent) => {
      const agentEvidence = evidence.filter(
        (item) => item.kind !== "chunk" || item.filingDate === undefined || item.filingDate <= asOf,
      );
      return [
        agent,
        await callValidatedAgent(
          agent,
          { plan, context: filteredContext, evidence: agentEvidence },
          dependencies.runSpecialist,
          options.retries ?? 2,
          dependencies.trace,
        ),
      ] as const;
    }));

    const opinions: Partial<Record<AgentName, CitationGatedOutput>> = {};
    const failedAgents: Partial<Record<AgentName, string>> = {};
    for (const [agent, result] of specialistResults) {
      if (result.output) opinions[agent] = result.output;
      else failedAgents[agent] = result.error ?? "Agent failed";
    }

    const riskContext = {
      vix: filteredContext.vix,
      annualizedVolatility: filteredContext.annualizedVolatility,
      currentPortfolioExposure: filteredContext.currentPortfolioExposure,
      currentSectorExposure: filteredContext.currentSectorExposure,
      sector: filteredContext.sector,
    };
    const arbitration = arbitrate({
      opinions,
      profile,
      horizon: plan.horizon,
      uniformWeights: options.uniformWeights,
      riskContext,
    });
    await dependencies.trace({
      type: "supervisor.decision_computed",
      ticker,
      decision: arbitration,
      failedAgents,
    });

    const rationale = await dependencies.writeRationale({
      decision: arbitration,
      opinions,
      ticker,
      asOf,
    });
    await dependencies.recordPaperDecision({
      ticker,
      asOf,
      decision: arbitration,
      opinions,
      rationale,
    });

    return {
      ticker,
      decision: arbitration,
      opinions,
      failedAgents,
      citationCoverage: Object.fromEntries(
        Object.entries(opinions).map(([agent, opinion]) => [agent, opinion.citationCoverage ?? 1]),
      ),
      rationale,
    };
  }));

  const result = { asOf, plan, tickers: tickerResults };
  await dependencies.trace({ type: "pipeline.completed", result });
  return result;
}
