import { LlmProvider, LlmStreamParams } from '../interfaces/llm-provider.interface';
import { consumeSseStream } from './sse.util';

interface GeminiStreamChunk {
  candidates?: Array<{
    content?: {
      parts?: Array<{ text?: string }>;
    };
  }>;
  error?: { message?: string };
}

export class GeminiLlmProvider implements LlmProvider {
  readonly providerName = 'gemini' as const;

  constructor(
    private readonly apiKey: string,
    readonly modelName: string,
  ) {}

  async streamCompletion(params: LlmStreamParams): Promise<string> {
    if (!this.apiKey) {
      throw new Error(
        'GEMINI_API_KEY is not configured. Get a free key at https://aistudio.google.com/apikey and set GEMINI_API_KEY in .env.',
      );
    }

    const shortModel = this.modelName.replace(/^models\//, '');
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${shortModel}:streamGenerateContent?alt=sse`;

    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        // Keep API key out of URLs and logs
        'x-goog-api-key': this.apiKey,
      },
      body: JSON.stringify({
        systemInstruction: {
          parts: [{ text: params.systemPrompt }],
        },
        contents: params.messages.map((m) => ({
          role: m.role === 'assistant' ? 'model' : 'user',
          parts: [{ text: m.content }],
        })),
        generationConfig: {
          temperature: 0.2,
          maxOutputTokens: 2048,
        },
      }),
      signal: params.signal,
    });

    if (!response.ok) {
      const errBody = (await response.json().catch(() => ({}))) as GeminiStreamChunk;
      throw new Error(errBody.error?.message ?? `Gemini LLM HTTP ${response.status}`);
    }

    let fullText = '';
    await consumeSseStream(response.body, params.signal, (data) => {
      const parsed = JSON.parse(data) as GeminiStreamChunk;
      const parts = parsed.candidates?.[0]?.content?.parts;
      if (!parts) return;
      for (const part of parts) {
        if (part.text) {
          fullText += part.text;
          params.onToken(part.text);
        }
      }
    });

    return fullText;
  }
}
