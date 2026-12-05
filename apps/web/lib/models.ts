// The public option ID stays stable; backend connection and service tier live in Harness.

export type ModelOption = {
  id: string;
  label: string;
  hint?: string;
  hermes: { model: string; provider: string };
};

// Keep old saved selections working without exposing provider details in the public UI.
export const MODEL_OPTIONS: ModelOption[] = [
  { id: "kimi", label: "极速模型", hermes: { model: "local-qwen", provider: "local-qwen" } },
];

export const DEFAULT_MODEL_ID = "kimi";

// 任何旧 id(step/deepseek/gpt56/grok45)都会回落到 kimi。
export function getModelOption(id?: string): ModelOption {
  return MODEL_OPTIONS.find((m) => m.id === id) ?? MODEL_OPTIONS[0];
}
