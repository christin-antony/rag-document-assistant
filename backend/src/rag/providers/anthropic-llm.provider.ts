import { LlmProvider, LlmStreamParams } from '../interfaces/llm-provider.interface';
import { consumeSseStream } from './sse.util';

interface AnthropicStreamEvent {
  type?: string;
  delta?: { type?: string; text?: string };
  error?: { message?: string };
}

export class AnthropicLlmProvider implements LlmProvider {
  readonly providerName = 'anthropic' as const;

  constructor(
    private readonly apiKey: string,
    readonly modelName: string,
  ) {}

  async streamCompletion(params: LlmStreamParams): Promise<string> {
    if (!this.apiKey) {
      throw new Error(
        'ANTHROPIC_API_KEY is not configured. Set it in .env or switch LLM_PROVIDER=gemini.',
      );
    }

    const response = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': this.apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: this.modelName,
        max_tokens: 2048,
        temperature: 0.2,
        stream: true,
        system: params.systemPrompt,
        messages: params.messages.map((m) => ({
          role: m.role,
          content: m.content,
        })),
      }),
      signal: params.signal,
    });

    if (!response.ok) {
      const errBody = (await response.json().catch(() => ({}))) as AnthropicStreamEvent;
      throw new Error(errBody.error?.message ?? `Anthropic LLM HTTP ${response.status}`);
    }

    let fullText = '';
    await consumeSseStream(response.body, params.signal, (data) => {
      const parsed = JSON.parse(data) as AnthropicStreamEvent;
      if (parsed.type === 'content_block_delta' && parsed.delta?.text) {
        fullText += parsed.delta.text;
        params.onToken(parsed.delta.text);
      }
    });

    return fullText;
  }
}
