import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { MessageRole } from '../../common/enums/message-role.enum';
import { ConversationEntity } from './conversation.entity';

export interface SourceCitation {
  index: number;
  chunkId: string;
  documentId: string;
  originalFilename: string;
  fileType: string;
  pageNumber: number | null;
  chunkIndex: number;
  similarity: number;
  snippet: string;
}

@Entity('messages')
@Index('IDX_messages_conversation_created', ['conversationId', 'createdAt'])
export class MessageEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'conversation_id', type: 'uuid' })
  conversationId: string;

  @ManyToOne(() => ConversationEntity, (conversation) => conversation.messages, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'conversation_id' })
  conversation: ConversationEntity;

  @Column({
    type: 'enum',
    enum: MessageRole,
    enumName: 'message_role_enum',
  })
  role: MessageRole;

  @Column({ type: 'text' })
  content: string;

  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" })
  sources: SourceCitation[];

  @Column({ type: 'jsonb', default: () => "'{}'::jsonb" })
  metadata: Record<string, unknown>;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
