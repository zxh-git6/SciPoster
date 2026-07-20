import type { JobResult, JobType, PaperInput } from "../types.js";

export async function runExternalProvider(
  provider: string,
  jobType: JobType,
  paper: PaperInput,
): Promise<JobResult> {
  return {
    jobType,
    provider,
    summary: `The ${provider} adapter is a placeholder. Route this job type to FastClaw or a real external service in production.`,
    outline: [
      `${provider} input adapter`,
      `${provider} execution`,
      "Normalize output for the frontend",
    ],
    assets: {
      charts: ["provider-generated-chart"],
      animations: ["provider-generated-animation"],
      figures: ["provider-generated-figure"],
    },
    deliverables: [
      {
        name: `${jobType}-${provider}-adapter.md`,
        format: "markdown",
        content: [
          `# ${provider} adapter placeholder`,
          "",
          `paper title: ${paper.title}`,
          `job type: ${jobType}`,
        ].join("\n"),
      },
    ],
    nextSteps: [
      "Replace this adapter with a real integration if you keep using it.",
      "Prefer routing production jobs through FastClaw.",
      "Keep the backend response format stable for the frontend.",
    ],
  };
}
