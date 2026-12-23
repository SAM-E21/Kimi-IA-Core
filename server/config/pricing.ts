export interface ModelPricing {
  modelId: string;
  inputPerMillionUsd: number;
  outputPerMillionUsd: number;
  label: string;
}

/**
 * Tarifas estimadas (USD por cada millón de tokens) para mostrar el gasto estimado
 * de las API Keys del usuario y en el panel administrativo.
 */
const MODEL_PRICING_TABLE: Record<string, ModelPricing> = {
  'kimi-core-general': {
    modelId: 'kimi-core-general',
    inputPerMillionUsd: 0.35,
    outputPerMillionUsd: 1.4,
    label: 'Estándar',
  },
  'kimi-core-fast': {
    modelId: 'kimi-core-fast',
    inputPerMillionUsd: 0.1,
    outputPerMillionUsd: 0.4,
    label: 'Ligero',
  },
  'kimi-core-reasoning': {
    modelId: 'kimi-core-reasoning',
    inputPerMillionUsd: 1.25,
    outputPerMillionUsd: 5.0,
    label: 'Razonamiento',
  },
  'kimi-core-code': {
    modelId: 'kimi-core-code',
    inputPerMillionUsd: 0.5,
    outputPerMillionUsd: 2.0,
    label: 'Código',
  },
  'kimi-core-multimodal': {
    modelId: 'kimi-core-multimodal',
    inputPerMillionUsd: 0.45,
    outputPerMillionUsd: 1.8,
    label: 'Multimodal',
  },
};

const DEFAULT_PRICING: ModelPricing = {
  modelId: 'default',
  inputPerMillionUsd: 0.35,
  outputPerMillionUsd: 1.4,
  label: 'Referencia',
};

export function getModelPricing(modelId: string | null | undefined): ModelPricing {
  if (!modelId) return DEFAULT_PRICING;
  const key = modelId.trim().toLowerCase();
  if (MODEL_PRICING_TABLE[key]) return MODEL_PRICING_TABLE[key];
  if (key.includes('fast') || key.includes('flash-lite') || key.includes('mini')) {
    return MODEL_PRICING_TABLE['kimi-core-fast'];
  }
  if (key.includes('reason') || key.includes('pro')) {
    return MODEL_PRICING_TABLE['kimi-core-reasoning'];
  }
  if (key.includes('code')) {
    return MODEL_PRICING_TABLE['kimi-core-code'];
  }
  return DEFAULT_PRICING;
}

export function estimateUsageCostUsd(
  modelId: string | null | undefined,
  promptTokens: number,
  completionTokens: number,
): number {
  const pricing = getModelPricing(modelId);
  const inTokens = Math.max(0, Number(promptTokens || 0));
  const outTokens = Math.max(0, Number(completionTokens || 0));
  const cost =
    (inTokens / 1_000_000) * pricing.inputPerMillionUsd +
    (outTokens / 1_000_000) * pricing.outputPerMillionUsd;
  return Number(cost.toFixed(6));
}

export function listPricingTable(): ModelPricing[] {
  return Object.values(MODEL_PRICING_TABLE);
}
