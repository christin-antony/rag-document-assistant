import { Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import {
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  OnGatewayDisconnect,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import * as crypto from 'crypto';
import Redis from 'ioredis';
import { Server, Socket } from 'socket.io';
import { AuthService } from '../auth/auth.service';
import { MessageRole } from '../common/enums/message-role.enum';
import { AuthenticatedUser } from '../common/interfaces/authenticated-user.interface';
import { RedisService } from '../common/redis/redis.service';
import { ConversationsService } from '../conversations/conversations.service';
import { DOCUMENT_EVENTS_CHANNEL } from '../document-processing/constants/queue.constants';
import { DocumentProcessingEvent } from '../document-processing/interfaces/processing-job.interface';
import { RagService } from '../rag/rag.service';

interface ChatSendPayload {
  conversationId?: string;
  message: string;
  documentIds?: string[];
  topK?: number;
  minSimilarity?: number;
}

interface ChatCancelPayload {
  conversationId: string;
}

interface ConversationRoomPayload {
  conversationId: string;
}

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

@WebSocketGateway({
  cors: {
    origin: (process.env.CORS_ORIGIN ?? 'http://localhost:5173,http://localhost:3000')
      .split(',')
      .map((o) => o.trim())
      .filter(Boolean),
    credentials: true,
  },
})
export class ChatGateway
  implements OnGatewayConnection, OnGatewayDisconnect, OnModuleInit, OnModuleDestroy
{
  @WebSocketServer()
  server: Server;

  private readonly logger = new Logger(ChatGateway.name);
  private readonly activeStreams = new Map<string, AbortController>();
  private redisSubscriber: Redis | null = null;

  constructor(
    private readonly authService: AuthService,
    private readonly conversationsService: ConversationsService,
    private readonly ragService: RagService,
    private readonly redisService: RedisService,
  ) {}

  async onModuleInit(): Promise<void> {
    // Headless BullMQ worker process should not subscribe to WS broadcast events
    if (process.env.WORKER_MODE === 'true') {
      return;
    }

    try {
      this.redisSubscriber = this.redisService.getClient().duplicate();
      this.redisSubscriber.on('error', (err) => {
        this.logger.warn(`Redis subscriber error: ${err.message}`);
      });

      this.redisSubscriber.on('message', (channel, rawMessage) => {
        if (channel !== DOCUMENT_EVENTS_CHANNEL || !this.server) return;
        try {
          const event = JSON.parse(rawMessage) as DocumentProcessingEvent;
          if (!event.userId || !event.event) return;
          // Emit strictly to the owning user's authenticated personal room
          this.server.to(`user:${event.userId}`).emit(event.event, event);
        } catch (err) {
          this.logger.warn(`Invalid document event payload: ${(err as Error).message}`);
        }
      });

      await this.redisSubscriber.subscribe(DOCUMENT_EVENTS_CHANNEL);
      this.logger.log(`Subscribed to Redis channel: ${DOCUMENT_EVENTS_CHANNEL}`);
    } catch (err) {
      this.logger.warn(`Failed to initialize document events subscriber: ${(err as Error).message}`);
    }
  }

  async onModuleDestroy(): Promise<void> {
    for (const controller of this.activeStreams.values()) {
      controller.abort();
    }
    this.activeStreams.clear();

    if (this.redisSubscriber) {
      try {
        await this.redisSubscriber.unsubscribe(DOCUMENT_EVENTS_CHANNEL);
        await this.redisSubscriber.quit();
      } catch {
        this.redisSubscriber.disconnect();
      }
      this.redisSubscriber = null;
    }
  }

  async handleConnection(client: Socket): Promise<void> {
    const rawToken =
      (typeof client.handshake.auth?.token === 'string' && client.handshake.auth.token) ||
      (typeof client.handshake.headers?.authorization === 'string' &&
        client.handshake.headers.authorization) ||
      '';

    try {
      const user = await this.authService.verifyAccessToken(rawToken);
      client.data.user = user;
      await client.join(`user:${user.id}`);
      this.logger.log(`Socket connected: id=${client.id} user=${user.id}`);
    } catch {
      this.logger.warn(`Rejected unauthenticated socket connection: id=${client.id}`);
      client.emit('chat:error', {
        conversationId: null,
        message: 'Authentication required. Provide a valid Bearer access token.',
      });
      client.disconnect(true);
    }
  }

  handleDisconnect(client: Socket): void {
    const user = client.data.user as AuthenticatedUser | undefined;
    // NOTE: Do NOT abort active LLM streams on disconnect so final assistant
    // responses are still persisted cleanly in PostgreSQL.
    this.logger.log(`Socket disconnected: id=${client.id} user=${user?.id ?? 'anonymous'}`);
  }

  @SubscribeMessage('conversation:join')
  async handleJoinConversation(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: ConversationRoomPayload,
  ) {
    const user = this.requireUser(client);
    if (!user || !payload?.conversationId || !UUID_REGEX.test(payload.conversationId)) {
      return { ok: false, error: 'Invalid conversation ID.' };
    }

    try {
      await this.conversationsService.findOneForUser(payload.conversationId, user.id);
      await client.join(`conversation:${payload.conversationId}`);
      return { ok: true, conversationId: payload.conversationId };
    } catch {
      return { ok: false, error: 'Conversation not found or access denied.' };
    }
  }

  @SubscribeMessage('conversation:leave')
  async handleLeaveConversation(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: ConversationRoomPayload,
  ) {
    if (payload?.conversationId && UUID_REGEX.test(payload.conversationId)) {
      await client.leave(`conversation:${payload.conversationId}`);
    }
    return { ok: true };
  }

  @SubscribeMessage('chat:cancel')
  handleCancel(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: ChatCancelPayload,
  ) {
    const user = this.requireUser(client);
    if (!user || !payload?.conversationId || !UUID_REGEX.test(payload.conversationId)) {
      return { ok: false };
    }

    const streamKey = `${user.id}:${payload.conversationId}`;
    const controller = this.activeStreams.get(streamKey);
    if (controller) {
      controller.abort();
      this.activeStreams.delete(streamKey);
      this.logger.log(`Cancelled active stream for ${streamKey}`);
      return { ok: true, cancelled: true };
    }

    return { ok: true, cancelled: false };
  }

  @SubscribeMessage('chat:send')
  async handleChatSend(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: ChatSendPayload,
  ): Promise<void> {
    const user = this.requireUser(client);
    if (!user) return;

    const question = typeof payload?.message === 'string' ? payload.message.trim() : '';
    if (!question || question.length > 4000) {
      client.emit('chat:error', {
        conversationId: payload?.conversationId ?? null,
        message: 'Message must be a non-empty string up to 4000 characters.',
      });
      return;
    }

    if (
      payload.documentIds &&
      (!Array.isArray(payload.documentIds) ||
        payload.documentIds.some((id) => typeof id !== 'string' || !UUID_REGEX.test(id)))
    ) {
      client.emit('chat:error', {
        conversationId: payload?.conversationId ?? null,
        message: 'documentIds must be an array of valid UUID v4 strings.',
      });
      return;
    }

    let conversationId = payload.conversationId;

    try {
      if (conversationId) {
        if (!UUID_REGEX.test(conversationId)) {
          client.emit('chat:error', { conversationId, message: 'Invalid conversation ID.' });
          return;
        }
        await this.conversationsService.findOneForUser(conversationId, user.id);
      } else {
        const created = await this.conversationsService.create(user.id);
        conversationId = created.id;
        client.emit('conversation:created', created);
      }
    } catch {
      client.emit('chat:error', {
        conversationId: conversationId ?? null,
        message: 'Conversation not found or access denied.',
      });
      return;
    }

    const room = `conversation:${conversationId}`;
    await client.join(room);

    // Fetch prior context BEFORE saving the current user message
    const history = await this.conversationsService.getRecentHistory(conversationId, user.id, 8);

    const userMessage = await this.conversationsService.addMessage({
      conversationId,
      role: MessageRole.USER,
      content: question,
    });

    const updatedTitle = await this.conversationsService.updateTitleIfDefault(
      conversationId,
      user.id,
      question,
    );
    if (updatedTitle) {
      this.server.to(room).emit('conversation:updated', {
        id: conversationId,
        title: updatedTitle,
      });
    }

    // Cancel any existing in-flight generation for the same user+conversation
    const streamKey = `${user.id}:${conversationId}`;
    const previousController = this.activeStreams.get(streamKey);
    if (previousController) {
      previousController.abort();
    }

    const controller = new AbortController();
    this.activeStreams.set(streamKey, controller);

    const tempMessageId = crypto.randomUUID();
    let tokenIndex = 0;

    this.server.to(room).emit('chat:typing', {
      conversationId,
      isTyping: true,
      userMessageId: userMessage.id,
    });

    try {
      const result = await this.ragService.generateStreamingAnswer({
        userId: user.id,
        question,
        history,
        documentIds: payload.documentIds,
        topK: payload.topK,
        minSimilarity: payload.minSimilarity,
        signal: controller.signal,
        onToken: (token) => {
          this.server.to(room).emit('chat:token', {
            conversationId,
            messageId: tempMessageId,
            token,
            index: tokenIndex,
          });
          tokenIndex += 1;
        },
      });

      const finalContent =
        result.content.trim().length > 0
          ? result.content
          : result.cancelled
            ? '[Generation stopped by user]'
            : 'No response generated.';

      const assistantMessage = await this.conversationsService.addMessage({
        conversationId,
        role: MessageRole.ASSISTANT,
        content: finalContent,
        sources: result.sources,
        metadata: {
          provider: result.provider,
          model: result.model,
          retrievedCount: result.retrievedCount,
          cancelled: result.cancelled,
          latencyMs: result.latencyMs,
        },
      });

      this.server.to(room).emit('chat:complete', {
        conversationId,
        message: assistantMessage,
        sources: result.sources,
        cancelled: result.cancelled,
      });
    } catch (err) {
      const errorMessage =
        err instanceof Error ? err.message : 'Failed to generate AI response.';
      this.logger.error(`Chat generation error for ${streamKey}: ${errorMessage}`);
      this.server.to(room).emit('chat:error', {
        conversationId,
        message: errorMessage,
      });
    } finally {
      if (this.activeStreams.get(streamKey) === controller) {
        this.activeStreams.delete(streamKey);
      }
      this.server.to(room).emit('chat:typing', {
        conversationId,
        isTyping: false,
      });
    }
  }

  private requireUser(client: Socket): AuthenticatedUser | null {
    const user = client.data.user as AuthenticatedUser | undefined;
    if (!user) {
      client.emit('chat:error', {
        conversationId: null,
        message: 'Authentication required.',
      });
      client.disconnect(true);
      return null;
    }
    return user;
  }
}
