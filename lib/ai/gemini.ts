const API_BASE = 'https://generativelanguage.googleapis.com/v1beta';
const TIMEOUT_MS = 45_000;

const EXCLUDED_MODEL_TERMS = ['image', 'tts', 'live', 'audio', 'transcribe', 'embedding'];
const DEFAULT_MODEL_ORDER = [
  'gemini-3.5-flash-lite',
  'gemini-3.1-flash-lite',
  'gemini-3.8-flash',
];

const BLOCKED_FINISH_REASONS = new Set([
  'SAFETY',
  'RECITATION',
  'BLOCKLIST',
  'PROHIBITED_CONTENT',
  'SPII',
  'IMAGE_SAFETY',
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function mapFetchError(err: unknown): Error {
  if (err instanceof Error && err.name === 'TimeoutError') {
    return new Error('Gemini request timed out after 45 seconds.');
  }
  return new Error('Network error while contacting Gemini. Check your connection and try again.');
}

async function mapHttpError(response: Response, apiKey: string): Promise<Error> {
  const status = response.status;
  if (status === 400) {
    let text = '';
    try {
      text = await response.text();
    } catch {
      text = '';
    }
    if (/api[ _-]?key/i.test(text)) {
      return new Error('Invalid Gemini API key. Check the key and try again.');
    }
    try {
      const parsed: unknown = JSON.parse(text);
      if (isRecord(parsed) && isRecord(parsed.error) && typeof parsed.error.message === 'string') {
        const redacted = apiKey
          ? parsed.error.message.split(apiKey).join('[redacted]')
          : parsed.error.message;
        const detail = redacted.trim().slice(0, 200);
        if (detail.length > 0) {
          return new Error(`Gemini rejected the request (HTTP 400): ${detail}`);
        }
      }
    } catch {
      // Fall through to generic HTTP 400 message.
    }
    return new Error('Gemini rejected the request (HTTP 400).');
  }
  if (status === 401 || status === 403) {
    return new Error('Invalid Gemini API key or insufficient permission.');
  }
  if (status === 404) {
    return new Error('Selected Gemini model was not found (HTTP 404). Pick another model.');
  }
  if (status === 429) {
    return new Error('Rate limit reached (HTTP 429). Please wait or pick another model.');
  }
  if (status >= 500 && status < 600) {
    return new Error(`Gemini service error (HTTP ${status}). Please try again later.`);
  }
  return new Error(`Gemini request failed (HTTP ${status}).`);
}

export function pickDefaultModel(models: string[]): string | null {
  for (const preferred of DEFAULT_MODEL_ORDER) {
    if (models.includes(preferred)) {
      return preferred;
    }
  }
  return models[0] ?? null;
}

export async function listModels(apiKey: string): Promise<string[]> {
  let response: Response;
  try {
    response = await fetch(`${API_BASE}/models?pageSize=200`, {
      method: 'GET',
      headers: {
        'x-goog-api-key': apiKey,
      },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (err) {
    throw mapFetchError(err);
  }

  if (!response.ok) {
    throw await mapHttpError(response, apiKey);
  }

  let data: unknown;
  try {
    data = await response.json();
  } catch {
    throw new Error('Gemini returned an unreadable model list.');
  }

  if (!isRecord(data) || !Array.isArray(data.models)) {
    return [];
  }

  const names: string[] = [];
  for (const item of data.models) {
    if (!isRecord(item)) {
      continue;
    }
    const rawName = item.name;
    const methods = item.supportedGenerationMethods;
    if (typeof rawName !== 'string' || !Array.isArray(methods)) {
      continue;
    }
    if (!methods.includes('generateContent')) {
      continue;
    }
    const name = rawName.startsWith('models/') ? rawName.slice('models/'.length) : rawName;
    const lower = name.toLowerCase();
    if (!lower.includes('flash')) {
      continue;
    }
    if (EXCLUDED_MODEL_TERMS.some((term) => lower.includes(term))) {
      continue;
    }
    names.push(name);
  }

  return names;
}

export async function generate(args: {
  apiKey: string;
  model: string;
  systemInstruction: string;
  prompt: string;
  schema: Record<string, unknown>;
}): Promise<string> {
  const { apiKey, model, systemInstruction, prompt, schema } = args;
  const endpoint = `${API_BASE}/models/${encodeURIComponent(model)}:generateContent`;

  let response: Response;
  try {
    response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: JSON.stringify({
        systemInstruction: {
          parts: [{ text: systemInstruction }],
        },
        contents: [
          {
            role: 'user',
            parts: [{ text: prompt }],
          },
        ],
        generationConfig: {
          responseFormat: {
            text: {
              mimeType: 'APPLICATION_JSON',
              schema,
            },
          },
        },
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (err) {
    throw mapFetchError(err);
  }

  if (!response.ok) {
    throw await mapHttpError(response, apiKey);
  }

  let data: unknown;
  try {
    data = await response.json();
  } catch {
    throw new Error('Gemini returned an unreadable response.');
  }

  if (!isRecord(data)) {
    throw new Error('Gemini returned an empty or blocked response.');
  }

  if (isRecord(data.promptFeedback) && typeof data.promptFeedback.blockReason === 'string') {
    throw new Error('Gemini returned an empty or blocked response.');
  }

  if (!Array.isArray(data.candidates) || data.candidates.length === 0) {
    throw new Error('Gemini returned an empty or blocked response.');
  }

  const candidate = data.candidates[0];
  if (!isRecord(candidate)) {
    throw new Error('Gemini returned an empty or blocked response.');
  }

  if (candidate.finishReason === 'MAX_TOKENS') {
    throw new Error('Gemini response was cut off (MAX_TOKENS). Try a shorter page or another model.');
  }
  if (
    typeof candidate.finishReason === 'string' &&
    BLOCKED_FINISH_REASONS.has(candidate.finishReason)
  ) {
    throw new Error('Gemini returned an empty or blocked response.');
  }

  if (!isRecord(candidate.content) || !Array.isArray(candidate.content.parts)) {
    throw new Error('Gemini returned an empty or blocked response.');
  }

  const textParts: string[] = [];
  for (const part of candidate.content.parts) {
    if (!isRecord(part)) {
      continue;
    }
    if (part.thought === true) {
      continue;
    }
    if (typeof part.text === 'string') {
      textParts.push(part.text);
    }
  }

  const joined = textParts.join('');
  if (joined.trim().length === 0) {
    throw new Error('Gemini returned an empty or blocked response.');
  }

  return joined;
}
