import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import { RedisService } from '../redis/redis.service';

export interface ServiceCheck {
  status: 'up' | 'down';
  latencyMs?: number;
  version?: string;
  error?: string;
}

@Injectable()
export class HealthService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly redisService: RedisService,
    private readonly configService: ConfigService,
  ) {}

  async check() {
    const [database, pgvector, redis] = await Promise.all([
      this.checkDatabase(),
      this.checkPgVector(),
      this.redisService.ping(),
    ]);

    const allUp =
      database.status === 'up' && pgvector.status === 'up' && redis.status === 'up';

    return {
      status: allUp ? 'ok' : 'degraded',
      phase: 1,
      timestamp: new Date().toISOString(),
      environment: this.configService.get<string>('app.nodeEnv', 'development'),
      services: {
        database,
        pgvector,
        redis,
      },
      ragConfig: {
        llmProvider: this.configService.get<string>('ai.llmProvider'),
        llmModel: this.configService.get<string>('ai.llmModel'),
        embeddingProvider: this.configService.get<string>('ai.embeddingProvider'),
        embeddingModel: this.configService.get<string>('ai.embeddingModel'),
        embeddingDimensions: this.configService.get<number>('ai.embeddingDimensions'),
        chunkSizeTokens: this.configService.get<number>('ai.chunkSizeTokens'),
        chunkOverlapTokens: this.configService.get<number>('ai.chunkOverlapTokens'),
        ragTopK: this.configService.get<number>('ai.ragTopK'),
      },
    };
  }

  private async checkDatabase(): Promise<ServiceCheck> {
    const start = Date.now();
    try {
      await this.dataSource.query('SELECT 1');
      return {
        status: 'up',
        latencyMs: Date.now() - start,
      };
    } catch (err) {
      return {
        status: 'down',
        error: err instanceof Error ? err.message : 'Database connection failed',
      };
    }
  }

  private async checkPgVector(): Promise<ServiceCheck> {
    const start = Date.now();
    try {
      const rows = (await this.dataSource.query(
        `SELECT extversion FROM pg_extension WHERE extname = 'vector'`,
      )) as Array<{ extversion: string }>;

      if (rows.length === 0) {
        return {
          status: 'down',
          error: 'pgvector extension is not installed',
        };
      }

      return {
        status: 'up',
        version: rows[0].extversion,
        latencyMs: Date.now() - start,
      };
    } catch (err) {
      return {
        status: 'down',
        error: err instanceof Error ? err.message : 'pgvector check failed',
      };
    }
  }
}
