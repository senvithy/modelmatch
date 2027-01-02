export const TASK_TYPES = ["writing", "analysis", "coding", "research", "summarization", "data_extraction", "brainstorming", "other"] as const;
export type TaskType = (typeof TASK_TYPES)[number];

export const TASK_TYPE_LABELS: Record<TaskType, string> = {
  writing: "Writing & editing",
  analysis: "Analysis & reasoning",
  coding: "Coding",
  research: "Research & explanation",
  summarization: "Summarizing",
  data_extraction: "Data extraction",
  brainstorming: "Brainstorming",
  other: "Other",
};

export interface Task {
  id: string;
  prompt: string;
  type: TaskType;
}

/** One model's answer to one task. Stored server-side with the real model id. */
export interface ModelResponse {
  taskId: string;
  modelId: string;
  text: string;
  latencyMs: number;
  inputTokens: number;
  outputTokens: number;
  costUSD: number;
  unconfirmedUSD?: number; // the most a failed call may still be billed; counts toward the daily budget only
  error?: string;
  cutOff?: boolean; // the answer hit the length limit partway through
}

export const CRITERIA = ["accuracy", "completeness", "clarity", "instruction_following"] as const;
export type Criterion = (typeof CRITERIA)[number];

export interface Grade {
  taskId: string;
  modelId: string;
  graderId: string;
  scores: Record<Criterion, number>; // 1–10
  overall: number; // mean of criteria
  rationale: string;
}

export interface BlindSlot {
  label: string; // "A", "B", ...
  modelId: string; // never sent to the browser before the reveal
}

export interface Vote {
  taskId: string;
  label: string;
}
