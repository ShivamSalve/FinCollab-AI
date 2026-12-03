import { readFile, writeFile } from "node:fs/promises";
import { fitCredibilityWeights } from "../src/weights";
import type { CredibilitySample } from "../src/weights";

type InputFile = {
  windowStart: string;
  windowEnd: string;
  samples: CredibilitySample[];
};

async function main() {
  const [, , inputPath, outputPath] = process.argv;
  if (!inputPath || !outputPath) {
    throw new Error("Usage: pnpm fit:weights <validation.json> <versioned-weights.json>");
  }

  const input = JSON.parse(await readFile(inputPath, "utf8")) as InputFile;
  const previous = await readFile(outputPath, "utf8").catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return null;
    throw error;
  });
  const version = previous ? JSON.parse(previous).version + 1 : 1;
  const fitted = fitCredibilityWeights(
    input.samples,
    version,
    input.windowStart,
    input.windowEnd,
  );
  await writeFile(outputPath, `${JSON.stringify(fitted, null, 2)}\n`, "utf8");
  console.log(`Wrote credibility weights version ${version} to ${outputPath}`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
