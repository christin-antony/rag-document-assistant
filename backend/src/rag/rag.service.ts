import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SourceCitation } from '../conversations/entities/message.entity';
import { RetrievalService } from '../retrieval/retrieval.service';
import { LlmMessage, LlmProvider } from './interfaces/llm-provider.interface';
import { buildCitations, buildRagSystemPrompt } from './prompts/rag-system.prompt';
import { AnthropicLlmProvider } from './providers/anthropic-llm.provider';
import { GeminiLlmProvider } from './providers/gemini-llm.provider';
import { OpenAILlmProvider } from './providers/openai-llm.provider';

export interface RagStreamResult {
  content: string;
  sources: SourceCitation[];
  provider: string;
  model: string;
  retrievedCount: number;
  cancelled: boolean;
  latencyMs: number;
}

@Injectable()
export class RagService {
  private readonly logger = new Logger(RagService.name);
  private readonly llmProvider: LlmProvider;

  constructor(
    private readonly configService: ConfigService,
    private readonly retrievalService: RetrievalService,
  ) {
    const providerName = this.configService.get<'openai' | 'anthropic' | 'gemini'>(
      'ai.llmProvider',
      'openai',
    );
    const defaultModel =
      providerName === 'anthropic'
        ? 'claude-3-5-sonnet-latest'
        : providerName === 'gemini'
          ? 'gemini-3.1-flash-lite'
          : 'gpt-4o-mini';
    const modelName = this.configService.get<string>('ai.llmModel', defaultModel);

    if (providerName === 'anthropic') {
      this.llmProvider = new AnthropicLlmProvider(
        this.configService.get<string>('ai.anthropicApiKey', ''),
        modelName,
      );
    } else if (providerName === 'gemini') {
      this.llmProvider = new GeminiLlmProvider(
        this.configService.get<string>('ai.geminiApiKey', ''),
        modelName,
      );
    } else {
      this.llmProvider = new OpenAILlmProvider(
        this.configService.get<string>('ai.openaiApiKey', ''),
        modelName,
      );
    }

    this.logger.log(
      `Active LLM provider: ${this.llmProvider.providerName} (${this.llmProvider.modelName})`,
    );
  }

  async generateStreamingAnswer(params: {
    userId: string;
    question: string;
    history: LlmMessage[];
    documentIds?: string[];
    topK?: number;
    minSimilarity?: number;
    signal: AbortSignal;
    onToken: (token: string) => void;
  }): Promise<RagStreamResult> {
    const start = Date.now();

    // 1) Retrieve relevant chunks strictly isolated to the authenticated user
    const searchResult = await this.retrievalService.searchSimilarChunks(params.userId, {
      query: params.question,
      topK: params.topK,
      minSimilarity: params.minSimilarity,
      documentIds: params.documentIds,
    });

    const chunks = searchResult.results;
    const sources = buildCitations(chunks);

    // 2) Short-circuit honestly if no sufficiently relevant chunks exist
    if (chunks.length === 0) {
      const noContextReply =
        'I could not find sufficiently relevant information in your uploaded documents to answer this question. Please verify your documents have finished processing or try rephrasing your question.';
      params.onToken(noContextReply);
      return {
        content: noContextReply,
        sources: [],
        provider: this.llmProvider.providerName,
        model: this.llmProvider.modelName,
        retrievedCount: 0,
        cancelled: false,
        latencyMs: Date.now() - start,
      };
    }

    // 3) Build prompt-injection-safe system prompt and stream LLM response
    const systemPrompt = buildRagSystemPrompt(chunks);
    const messages: LlmMessage[] = [
      ...params.history.slice(-8),
      { role: 'user', content: params.question },
    ];

    let accumulated = '';
    let cancelled = false;

    try {
      await this.llmProvider.streamCompletion({
        systemPrompt,
        messages,
        signal: params.signal,
        onToken: (token) => {
          accumulated += token;
          params.onToken(token);
        },
      });
    } catch (err) {
      if (params.signal.aborted || (err instanceof Error && err.name === 'AbortError')) {
        cancelled = true;
      } else {
        throw err;
      }
    }

    if (params.signal.aborted) {
      cancelled = true;
    }

    return {
      content: accumulated,
      sources,
      provider: this.llmProvider.providerName,
      model: this.llmProvider.modelName,
      retrievedCount: chunks.length,
      cancelled,
      latencyMs: Date.now() - start,
    };
  }
}
