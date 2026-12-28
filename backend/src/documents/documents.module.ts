import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { MulterModule } from '@nestjs/platform-express';
import { TypeOrmModule } from '@nestjs/typeorm';
import * as crypto from 'crypto';
import * as fs from 'fs';
import { diskStorage } from 'multer';
import * as path from 'path';
import { DocumentProcessingModule } from '../document-processing/document-processing.module';
import { DocumentsController } from './documents.controller';
import { DocumentsService } from './documents.service';
import { DocumentEntity } from './entities/document.entity';
import { resolveSupportedFile } from './utils/file-validation.util';

@Module({
  imports: [
    TypeOrmModule.forFeature([DocumentEntity]),
    DocumentProcessingModule,
    MulterModule.registerAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => {
        const uploadDir = path.resolve(
          configService.get<string>('app.uploadDir', './uploads'),
        );
        const maxFileSizeMb = configService.get<number>('app.maxFileSizeMb', 20);

        fs.mkdirSync(uploadDir, { recursive: true });

        return {
          storage: diskStorage({
            destination: (_req, _file, cb) => {
              fs.mkdirSync(uploadDir, { recursive: true });
              cb(null, uploadDir);
            },
            filename: (_req, file, cb) => {
              try {
                const { extension } = resolveSupportedFile(file.originalname, file.mimetype);
                cb(null, `${crypto.randomUUID()}${extension}`);
              } catch (err) {
                cb(err as Error, '');
              }
            },
          }),
          limits: {
            fileSize: maxFileSizeMb * 1024 * 1024,
            files: 1,
          },
          fileFilter: (_req, file, cb) => {
            try {
              resolveSupportedFile(file.originalname, file.mimetype);
              cb(null, true);
            } catch (err) {
              cb(err as Error, false);
            }
          },
        };
      },
    }),
  ],
  controllers: [DocumentsController],
  providers: [DocumentsService],
  exports: [DocumentsService, TypeOrmModule],
})
export class DocumentsModule {}
