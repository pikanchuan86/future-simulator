/** 前端展示用模型列表 */
export type PublicModelOption = {
  id: string;
  label: string;
};

export const PUBLIC_MODEL_OPTIONS: PublicModelOption[] = [
  { id: "kimi", label: "极速模型" },
];

export const DEFAULT_MODEL_ID = "kimi";

export function publicModelLabel(id: string, lang: "zh" | "en"): string {
  const labels: Record<string, { zh: string; en: string }> = {
    kimi: { zh: "极速模型", en: "Fast" },
  };
  return labels[id]?.[lang] ?? id;
}
