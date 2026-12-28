export interface LlmMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface LlmStreamParams {
  systemPrompt: string;
  messages: LlmMessage[];
  signal: AbortSignal;
  onToken: (token: string) => void;
}

export interface LlmProvider {
  readonly providerName: 'openai' | 'anthropic' | 'gemini';
  readonly modelName: string;
  streamCompletion(params: LlmStreamParams): Promise<string>;
}
