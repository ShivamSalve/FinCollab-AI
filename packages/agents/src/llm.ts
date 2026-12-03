import Groq from "groq-sdk";
import {
  coordinatorPlanSchema,
  specialistOutputSchema,
} from "./schemas";
import type { AgentName, CoordinatorPlan, Evidence, SpecialistOutput } from "./schemas";

type JsonRequest = {
  system: string;
  prompt: string;
  model: string;
};

async function requestJson(client: Groq, request: JsonRequest): Promise<unknown> {
  const completion = await client.chat.completions.create({
    messages: [
      { role: "system", content: request.system },
      { role: "user", content: request.prompt },
    ],
    model: request.model,
    temperature: 0,
    response_format: { type: "json_object" },
  });
  const content = completion.choices[0]?.message?.content;
  if (!content) throw new Error("LLM returned an empty response");
  return JSON.parse(content);
}

export function createLlmAdapters(apiKey: string) {
  if (!apiKey.trim()) throw new Error("GROQ_API_KEY is required");
  const client = new Groq({ apiKey });
  const orchestrationModel = "openai/gpt-oss-120b";
  const advisoryModel = "llama-3.3-70b-versatile";

  return {
    async coordinate(query: string, profile: object, asOf: string): Promise<CoordinatorPlan> {
      const output = await requestJson(client, {
        model: orchestrationModel,
        system: "You are a task planner. Do not make financial decisions or calculate indicators. Return JSON only.",
        prompt: `Create a plan for query ${JSON.stringify(query)} using profile ${JSON.stringify(profile)} as of ${asOf}.
Return JSON with tickers (uppercase symbols), horizon (short, medium, or long), goal, and subtasks containing one task for each specialist agent (fundamental, technical, macro, sentiment).`,
      });
      return coordinatorPlanSchema.parse(output);
    },

    async runSpecialist(
      agent: AgentName,
      input: {
        plan: CoordinatorPlan;
        context: { ticker: string; asOf: string; market: Record<string, number> };
        evidence: Evidence[];
      },
    ): Promise<SpecialistOutput> {
      const output = await requestJson(client, {
        model: orchestrationModel,
        system: `You are the ${agent} research specialist. Interpret supplied evidence only. Do not calculate values that are provided. Do not invent evidence IDs. Return strict JSON only.`,
        prompt: `Analyze ticker ${input.context.ticker} as of ${input.context.asOf}.
Goal: ${input.plan.goal}
Horizon: ${input.plan.horizon}
Market context and computed indicators: ${JSON.stringify(input.context.market)}
Evidence available (cite only these IDs): ${JSON.stringify(input.evidence)}
Return exactly: {"agent":"${agent}","verdict":"BUY|HOLD|SELL","confidence":0.0,"key_metrics":[{"id":"M:...","name":"...","value":0,"source":"yahoo|computed|rag"}],"claims":[{"text":"...","evidence_id":"..."}],"risks":["..."]}.`,
      });
      return specialistOutputSchema.parse(output);
    },

    async writeRationale(input: {
      decision: { decision: string; calibratedConfidence: number; positionWeight: number; firedRules: string[] };
      opinions: Partial<Record<AgentName, SpecialistOutput>>;
      ticker: string;
      asOf: string;
    }): Promise<string> {
      const completion = await client.chat.completions.create({
        messages: [
          {
            role: "system",
            content: "Write a concise evidence-based explanation of the already-computed paper-trading decision. Do not change, question, or recalculate the decision. Output plain text only.",
          },
          {
            role: "user",
            content: `Decision: ${JSON.stringify(input.decision)}
Ticker: ${input.ticker}; as of: ${input.asOf}
Specialist opinions: ${JSON.stringify(input.opinions)}
Explain the computed decision and risk rules in at most 120 words.`,
          },
        ],
        model: advisoryModel,
        temperature: 0,
        max_tokens: 220,
      });
      const rationale = completion.choices[0]?.message?.content?.trim();
      if (!rationale) throw new Error("LLM returned an empty rationale");
      return rationale;
    },
  };
}
