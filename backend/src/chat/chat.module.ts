import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { ConversationsModule } from '../conversations/conversations.module';
import { RagModule } from '../rag/rag.module';
import { ChatGateway } from './chat.gateway';

@Module({
  imports: [AuthModule, ConversationsModule, RagModule],
  providers: [ChatGateway],
})
export class ChatModule {}
