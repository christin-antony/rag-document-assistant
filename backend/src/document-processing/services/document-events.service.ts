import { Injectable, Logger } from '@nestjs/common';
import { RedisService } from '../../common/redis/redis.service';
import { DOCUMENT_EVENTS_CHANNEL } from '../constants/queue.constants';
import { DocumentProcessingEvent } from '../interfaces/processing-job.interface';

@Injectable()
export class DocumentEventsService {
  private readonly logger = new Logger(DocumentEventsService.name);

  constructor(private readonly redisService: RedisService) {}

  async publish(event: Omit<DocumentProcessingEvent, 'timestamp'>): Promise<void> {
    const payload: DocumentProcessingEvent = {
      ...event,
      timestamp: new Date().toISOString(),
    };

    try {
      const client = this.redisService.getClient();
      if (client.status === 'wait') {
        await client.connect();
      }
      await client.publish(DOCUMENT_EVENTS_CHANNEL, JSON.stringify(payload));
    } catch (err) {
      this.logger.warn(
        `Failed to publish ${event.event} for doc=${event.documentId}: ${(err as Error).message}`,
      );
    }
  }
}
