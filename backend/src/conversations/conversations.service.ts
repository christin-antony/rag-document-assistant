import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { MessageRole } from '../common/enums/message-role.enum';
import { CreateConversationDto, ListConversationsDto } from './dto/conversation.dto';
import { ConversationEntity } from './entities/conversation.entity';
import { MessageEntity, SourceCitation } from './entities/message.entity';

export const DEFAULT_CONVERSATION_TITLE = 'New Conversation';

@Injectable()
export class ConversationsService {
  constructor(
    @InjectRepository(ConversationEntity)
    private readonly conversationsRepository: Repository<ConversationEntity>,
    @InjectRepository(MessageEntity)
    private readonly messagesRepository: Repository<MessageEntity>,
  ) {}

  async create(userId: string, dto?: CreateConversationDto): Promise<ConversationEntity> {
    const title = dto?.title?.trim() || DEFAULT_CONVERSATION_TITLE;
    const entity = this.conversationsRepository.create({
      userId,
      title: title.slice(0, 255),
    });
    return this.conversationsRepository.save(entity);
  }

  async findAllForUser(
    userId: string,
    query: ListConversationsDto,
  ): Promise<{
    items: ConversationEntity[];
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  }> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 30;

    const [items, total] = await this.conversationsRepository.findAndCount({
      where: { userId },
      order: { updatedAt: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });

    return {
      items,
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    };
  }

  async findOneForUser(conversationId: string, userId: string): Promise<ConversationEntity> {
    const conversation = await this.conversationsRepository.findOne({
      where: { id: conversationId, userId },
    });

    if (!conversation) {
      throw new NotFoundException('Conversation not found');
    }

    return conversation;
  }

  async getMessagesForUser(
    conversationId: string,
    userId: string,
    limit = 200,
  ): Promise<MessageEntity[]> {
    await this.findOneForUser(conversationId, userId);

    return this.messagesRepository.find({
      where: { conversationId },
      order: { createdAt: 'ASC' },
      take: Math.min(500, Math.max(1, limit)),
    });
  }

  async getRecentHistory(
    conversationId: string,
    userId: string,
    limit = 8,
  ): Promise<Array<{ role: 'user' | 'assistant'; content: string }>> {
    await this.findOneForUser(conversationId, userId);

    const rows = await this.messagesRepository.find({
      where: { conversationId },
      order: { createdAt: 'DESC' },
      take: limit,
    });

    return rows
      .reverse()
      .filter((m) => m.role === MessageRole.USER || m.role === MessageRole.ASSISTANT)
      .map((m) => ({
        role: m.role as 'user' | 'assistant',
        content: m.content,
      }));
  }

  async addMessage(params: {
    conversationId: string;
    role: MessageRole;
    content: string;
    sources?: SourceCitation[];
    metadata?: Record<string, unknown>;
  }): Promise<MessageEntity> {
    const message = this.messagesRepository.create({
      conversationId: params.conversationId,
      role: params.role,
      content: params.content,
      sources: params.sources ?? [],
      metadata: params.metadata ?? {},
    });
    const saved = await this.messagesRepository.save(message);

    await this.conversationsRepository.update(
      { id: params.conversationId },
      { updatedAt: new Date() },
    );

    return saved;
  }

  async updateTitleIfDefault(
    conversationId: string,
    userId: string,
    firstQuestion: string,
  ): Promise<string | null> {
    const trimmed = firstQuestion.trim().replace(/\s+/g, ' ');
    if (!trimmed) return null;

    const title = trimmed.length > 64 ? `${trimmed.slice(0, 61)}...` : trimmed;
    const result = await this.conversationsRepository.update(
      { id: conversationId, userId, title: DEFAULT_CONVERSATION_TITLE },
      { title },
    );

    return (result.affected ?? 0) > 0 ? title : null;
  }

  async removeForUser(
    conversationId: string,
    userId: string,
  ): Promise<{ message: string; id: string }> {
    const conversation = await this.findOneForUser(conversationId, userId);
    await this.conversationsRepository.delete({ id: conversation.id, userId });
    return { message: 'Conversation deleted successfully', id: conversation.id };
  }
}
