import type { NvidiaVerificationResult } from '../src/types/workspace.ts';
import {
  NVIDIA_CHAT_COMPLETIONS_URL,
  NVIDIA_MODELS_URL,
  RETIRED_NVIDIA_MODELS,
  getAvailableModels,
  getConfiguredDefaultModel,
  getNvidiaApiKey,
} from './config.ts';

export interface NvidiaChatMessageInput {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface NvidiaCompletionResult {
  content: string;
  model: string;
  usage?: {
    promptTokens?: number;
    completionTokens?: number;
    totalTokens?: number;
  };
}

export class NvidiaConfigError extends Error {
  readonly statusCode: number;
  readonly code: string;

  constructor(message: string, statusCode = 503, code = 'NVIDIA_API_KEY_MISSING') {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
  }
}

export class NvidiaUpstreamError extends Error {
  readonly statusCode: number;
  readonly code: string;

  constructor(message: string, statusCode = 502, code = 'NVIDIA_UPSTREAM_ERROR') {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
  }
}

export function resolveAllowedModel(requestedModel?: string): string {
  const trimmed = (requestedModel || '').trim();
  if (!trimmed || RETIRED_NVIDIA_MODELS.has(trimmed)) {
    return getConfiguredDefaultModel();
  }
  const availableIds = new Set(getAvailableModels().map((m) => m.id));
  if (availableIds.has(trimmed)) {
    return trimmed;
  }
  return getConfiguredDefaultModel();
}

export async function fetchAccountNvidiaModels(): Promise<string[]> {
  const apiKey = getNvidiaApiKey();
  if (!apiKey) {
    return [];
  }
  try {
    const res = await fetch(NVIDIA_MODELS_URL, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) {
      return [];
    }
    const payload = (await res.json()) as { data?: Array<{ id?: string }> };
    if (!Array.isArray(payload.data)) {
      return [];
    }
    return payload.data
      .map((item) => item.id)
      .filter((id): id is string => typeof id === 'string' && id.includes('nemotron'));
  } catch {
    return [];
  }
}

export async function requestNemotronCompletion(params: {
  model?: string;
  messages: NvidiaChatMessageInput[];
  temperature: number;
  maxTokens: number;
}): Promise<NvidiaCompletionResult> {
  const apiKey = getNvidiaApiKey();
  if (!apiKey) {
    throw new NvidiaConfigError(
      'NVIDIA_API_KEY is not configured on the server. Set NVIDIA_API_KEY in server environment secrets to run live Nemotron inference.',
      503,
      'NVIDIA_API_KEY_MISSING',
    );
  }

  const requested = (params.model || '').trim();
  if (requested && RETIRED_NVIDIA_MODELS.has(requested)) {
    throw new NvidiaUpstreamError(
      `Model "${requested}" has reached end-of-life (retired). Switch to "${getConfiguredDefaultModel()}" in Settings.`,
      410,
      'NVIDIA_MODEL_RETIRED',
    );
  }

  const model = resolveAllowedModel(params.model);
  const temperature = Math.min(1, Math.max(0, params.temperature));
  const maxTokens = Math.min(4096, Math.max(1, Math.round(params.maxTokens)));

  const response = await fetch(NVIDIA_CHAT_COMPLETIONS_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      messages: params.messages,
      temperature,
      max_tokens: maxTokens,
      stream: false,
    }),
    signal: AbortSignal.timeout(45000),
  });

  if (!response.ok) {
    let upstreamDetail = '';
    try {
      const errorPayload = (await response.json()) as {
        detail?: string;
        message?: string;
        error?: { message?: string };
      };
      upstreamDetail =
        errorPayload.error?.message || errorPayload.detail || errorPayload.message || '';
    } catch {
      // Non-JSON error body
    }

    if (response.status === 410) {
      throw new NvidiaUpstreamError(
        `Model "${model}" returned HTTP 410 (retired / end-of-life) and was not retried.${upstreamDetail ? ` Detail: ${upstreamDetail}` : ''}`,
        410,
        'NVIDIA_MODEL_RETIRED',
      );
    }

    if (response.status === 404) {
      throw new NvidiaUpstreamError(
        `Model "${model}" is not available to this NVIDIA account (HTTP 404).${upstreamDetail ? ` Detail: ${upstreamDetail}` : ''}`,
        404,
        'NVIDIA_MODEL_UNAVAILABLE',
      );
    }

    const upstreamMessage = upstreamDetail
      ? `NVIDIA Build API error (${response.status}): ${upstreamDetail}`
      : `NVIDIA Build API returned HTTP ${response.status}.`;

    throw new NvidiaUpstreamError(
      upstreamMessage,
      response.status === 401 || response.status === 403 ? 502 : response.status,
      'NVIDIA_UPSTREAM_ERROR',
    );
  }

  const payload = (await response.json()) as {
    model?: string;
    choices?: Array<{
      message?: {
        content?: string;
      };
    }>;
    usage?: {
      prompt_tokens?: number;
      completion_tokens?: number;
      total_tokens?: number;
    };
  };

  const content = payload.choices?.[0]?.message?.content?.trim();
  if (!content) {
    throw new NvidiaUpstreamError(
      'NVIDIA Build API returned an empty completion response.',
      502,
      'NVIDIA_EMPTY_RESPONSE',
    );
  }

  return {
    content,
    model: payload.model || model,
    usage: payload.usage
      ? {
          promptTokens: payload.usage.prompt_tokens,
          completionTokens: payload.usage.completion_tokens,
          totalTokens: payload.usage.total_tokens,
        }
      : undefined,
  };
}

export async function verifyNvidiaConnection(
  modelId?: string,
): Promise<NvidiaVerificationResult> {
  const checkedAt = new Date().toISOString();
  const apiKey = getNvidiaApiKey();

  if (!apiKey) {
    return {
      connected: false,
      code: 'NVIDIA_API_KEY_MISSING',
      message:
        'NVIDIA_API_KEY is not set in backend environment variables. Live verification cannot run without a server secret.',
      checkedAt,
    };
  }

  const model = resolveAllowedModel(modelId);
  try {
    const result = await requestNemotronCompletion({
      model,
      messages: [{ role: 'user', content: 'Respond with OK.' }],
      temperature: 0,
      maxTokens: 256,
    });
    return {
      connected: true,
      code: 'CONNECTED',
      message: `Verified live connection to NVIDIA Build API using ${result.model}.`,
      model: result.model,
      checkedAt,
    };
  } catch (err) {
    const code =
      err instanceof NvidiaUpstreamError ? err.code : 'CONNECTION_FAILED';
    let message =
      err instanceof Error ? err.message : 'Failed to reach NVIDIA Build API.';

    if (code === 'NVIDIA_MODEL_RETIRED' || code === 'NVIDIA_MODEL_UNAVAILABLE') {
      const accountModels = await fetchAccountNvidiaModels();
      if (accountModels.length > 0) {
        message += ` Available Nemotron models on your account: ${accountModels.slice(0, 6).join(', ')}.`;
      }
    }

    return {
      connected: false,
      code,
      message,
      model,
      checkedAt,
    };
  }
}
