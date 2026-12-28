import { LlmProvider, LlmStreamParams } from '../interfaces/llm-provider.interface';
import { consumeSseStream } from './sse.util';

interface OpenAIStreamChunk {
  choices?: Array<{ delta?: { content?: string } }>;
  error?: { message?: string };
}

export class OpenAILlmProvider implements LlmProvider {
  readonly providerName = 'openai' as const;

  constructor(
    private readonly apiKey: string,
    readonly modelName: string,
  ) {}

  async streamCompletion(params: LlmStreamParams): Promise<string> {
    if (!this.apiKey) {
      throw new Error(
        'OPENAI_API_KEY is not configured. Set it in .env or switch LLM_PROVIDER=gemini.',
      );
    }

    const response = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.apiKey}`,
      },
      body: JSON.stringify({
        model: this.modelName,
        stream: true,
        temperature: 0.2,
        messages: [
          { role: 'system', content: params.systemPrompt },
          ...params.messages,
        ],
      }),
      signal: params.signal,
    });

    if (!response.ok) {
      const errBody = (await response.json().catch(() => ({}))) as OpenAIStreamChunk;
      throw new Error(errBody.error?.message ?? `OpenAI LLM HTTP ${response.status}`);
    }

    let fullText = '';
    await consumeSseStream(response.body, params.signal, (data) => {
      const parsed = JSON.parse(data) as OpenAIStreamChunk;
      const token = parsed.choices?.[0]?.delta?.content;
      if (token) {
        fullText += token;
        params.onToken(token);
      }
    });

    return fullText;
  }
}
