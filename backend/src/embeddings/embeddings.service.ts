import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EmbeddingProvider } from './interfaces/embedding-provider.interface';
import { GeminiEmbeddingProvider } from './providers/gemini-embedding.provider';
import { OpenAIEmbeddingProvider } from './providers/openai-embedding.provider';

@Injectable()
export class EmbeddingsService {
  private readonly logger = new Logger(EmbeddingsService.name);
  private readonly provider: EmbeddingProvider;

  constructor(private readonly configService: ConfigService) {
    const providerName = this.configService.get<'openai' | 'gemini'>(
      'ai.embeddingProvider',
      'openai',
    );
    const modelName = this.configService.get<string>(
      'ai.embeddingModel',
      providerName === 'gemini' ? 'gemini-embedding-001' : 'text-embedding-3-small',
    );
    const dimensions = this.configService.get<number>('ai.embeddingDimensions', 1536);

    if (providerName === 'gemini') {
      const apiKey = this.configService.get<string>('ai.geminiApiKey', '');
      this.provider = new GeminiEmbeddingProvider(apiKey, modelName, dimensions);
    } else {
      const apiKey = this.configService.get<string>('ai.openaiApiKey', '');
      this.provider = new OpenAIEmbeddingProvider(apiKey, modelName, dimensions);
    }

    this.logger.log(
      `Active embedding provider: ${this.provider.providerName} (${this.provider.modelName}, ${this.provider.dimensions}d)`,
    );
  }

  getMetadata(): { provider: string; model: string; dimensions: number } {
    return {
      provider: this.provider.providerName,
      model: this.provider.modelName,
      dimensions: this.provider.dimensions,
    };
  }

  async embedDocuments(texts: string[]): Promise<number[][]> {
    if (texts.length === 0) return [];
    const cleaned = texts.map((t) => t.trim());
    return this.provider.embedBatch(cleaned, 'document');
  }

  async embedQuery(query: string): Promise<number[]> {
    const trimmed = query.trim();
    if (!trimmed) {
      throw new Error('Cannot generate embedding for an empty query.');
    }
    const [vector] = await this.provider.embedBatch([trimmed], 'query');
    return vector;
  }
}
