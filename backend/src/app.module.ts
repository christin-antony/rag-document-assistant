import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerModule } from '@nestjs/throttler';
import { AuthModule } from './auth/auth.module';
import { ChatModule } from './chat/chat.module';
import { HttpThrottlerGuard } from './common/guards/http-throttler.guard';
import { JwtAuthGuard } from './common/guards/jwt-auth.guard';
import { RolesGuard } from './common/guards/roles.guard';
import { HealthModule } from './common/health/health.module';
import { RedisModule } from './common/redis/redis.module';
import { aiConfig, appConfig, databaseConfig, jwtConfig, redisConfig } from './config/configuration';
import { envValidationSchema } from './config/env.validation';
import { ConversationsModule } from './conversations/conversations.module';
import { DatabaseModule } from './database/database.module';
import { DocumentProcessingModule } from './document-processing/document-processing.module';
import { DocumentsModule } from './documents/documents.module';
import { EmbeddingsModule } from './embeddings/embeddings.module';
import { RagModule } from './rag/rag.module';
import { RetrievalModule } from './retrieval/retrieval.module';
import { UsersModule } from './users/users.module';

/**
 * Root NestJS application module — all backend feature modules registered.
 */
@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      cache: true,
      envFilePath: ['.env', '../.env'],
      load: [appConfig, databaseConfig, redisConfig, jwtConfig, aiConfig],
      validationSchema: envValidationSchema,
      validationOptions: {
        abortEarly: false,
      },
    }),
    ThrottlerModule.forRoot([
      {
        name: 'default',
        ttl: 60000,
        limit: 100,
      },
    ]),
    BullModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => ({
        connection: {
          host: configService.get<string>('redis.host', 'localhost'),
          port: configService.get<number>('redis.port', 6379),
          password: configService.get<string | undefined>('redis.password'),
        },
      }),
    }),
    DatabaseModule,
    RedisModule,
    HealthModule,
    UsersModule,
    AuthModule,
    DocumentProcessingModule,
    DocumentsModule,
    EmbeddingsModule,
    RetrievalModule,
    ConversationsModule,
    RagModule,
    ChatModule,
  ],
  providers: [
    // Rate-limit HTTP traffic, then enforce fail-closed JWT + RBAC guards
    { provide: APP_GUARD, useClass: HttpThrottlerGuard },
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
  ],
})
export class AppModule {}
