import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { RedisService } from '../common/redis/redis.service';
import { WorkerModule } from './worker.module';

/**
 * Dedicated background worker entrypoint running BullMQ processors
 * for asynchronous document extraction and chunking (plus embeddings in Phase 5).
 */
async function bootstrapWorker() {
  const logger = new Logger('WorkerBootstrap');
  const app = await NestFactory.createApplicationContext(WorkerModule);
  app.enableShutdownHooks();

  const redisService = app.get(RedisService);
  const redisStatus = await redisService.ping();

  if (redisStatus.status === 'up') {
    logger.log(`Worker connected to Redis (${redisStatus.latencyMs}ms)`);
  } else {
    logger.warn(`Worker could not reach Redis yet: ${redisStatus.error ?? 'unknown error'}`);
  }

  logger.log(
    `BullMQ DocumentProcessingProcessor ready (concurrency=${process.env.WORKER_CONCURRENCY ?? '3'})`,
  );

  const shutdown = async (signal: string) => {
    logger.log(`Received ${signal}, shutting down worker gracefully...`);
    await app.close();
    process.exit(0);
  };

  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
}

void bootstrapWorker();
