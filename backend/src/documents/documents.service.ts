import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { DocumentStatus } from '../common/enums/document-status.enum';
import { DocumentQueueService } from '../document-processing/services/document-queue.service';
import { ListDocumentsDto } from './dto/list-documents.dto';
import { DocumentEntity } from './entities/document.entity';
import {
  resolveSupportedFile,
  safeUnlink,
  sanitizeOriginalFilename,
  verifyFileSignature,
} from './utils/file-validation.util';

export interface DocumentResponse {
  id: string;
  userId: string;
  originalFilename: string;
  fileType: string;
  mimeType: string;
  fileSize: number;
  status: DocumentStatus;
  errorMessage: string | null;
  totalChunks: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface DocumentStatsResponse {
  total: number;
  uploaded: number;
  processing: number;
  completed: number;
  failed: number;
}

@Injectable()
export class DocumentsService {
  private readonly logger = new Logger(DocumentsService.name);
  private readonly uploadDir: string;

  constructor(
    @InjectRepository(DocumentEntity)
    private readonly documentsRepository: Repository<DocumentEntity>,
    private readonly configService: ConfigService,
    private readonly documentQueueService: DocumentQueueService,
  ) {
    this.uploadDir = this.configService.get<string>('app.uploadDir', './uploads');
  }

  toResponse(doc: DocumentEntity): DocumentResponse {
    return {
      id: doc.id,
      userId: doc.userId,
      originalFilename: doc.originalFilename,
      fileType: doc.fileType,
      mimeType: doc.mimeType,
      fileSize: Number(doc.fileSize),
      status: doc.status,
      errorMessage: doc.errorMessage,
      totalChunks: doc.totalChunks,
      createdAt: doc.createdAt,
      updatedAt: doc.updatedAt,
    };
  }

  async createFromUpload(
    userId: string,
    file: Express.Multer.File | undefined,
  ): Promise<DocumentResponse> {
    if (!file) {
      throw new BadRequestException('No file uploaded. Use multipart field name "file".');
    }

    try {
      const { fileType } = resolveSupportedFile(file.originalname, file.mimetype);
      await verifyFileSignature(file.path, fileType);

      const originalFilename = sanitizeOriginalFilename(file.originalname);

      const entity = this.documentsRepository.create({
        userId,
        filename: file.filename,
        originalFilename,
        filePath: file.path,
        fileType,
        mimeType: file.mimetype,
        fileSize: String(file.size),
        status: DocumentStatus.UPLOADED,
        errorMessage: null,
        totalChunks: 0,
      });

      const saved = await this.documentsRepository.save(entity);
      this.logger.log(`Document uploaded: id=${saved.id} user=${userId} type=${fileType} size=${file.size}`);

      // Enqueue background processing without blocking the HTTP upload response
      try {
        await this.documentQueueService.enqueueDocumentProcessing(saved.id, userId);
      } catch (queueErr) {
        const message = `Failed to enqueue processing job: ${(queueErr as Error).message}`;
        this.logger.error(message);
        saved.status = DocumentStatus.FAILED;
        saved.errorMessage = message;
        await this.documentsRepository.save(saved);
      }

      return this.toResponse(saved);
    } catch (err) {
      // Never leave rejected files orphaned on disk
      await safeUnlink(file.path, this.uploadDir).catch(() => undefined);
      throw err;
    }
  }

  async findAllForUser(
    userId: string,
    query: ListDocumentsDto,
  ): Promise<{
    items: DocumentResponse[];
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  }> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;

    const qb = this.documentsRepository
      .createQueryBuilder('doc')
      .where('doc.user_id = :userId', { userId });

    if (query.status) {
      qb.andWhere('doc.status = :status', { status: query.status });
    }

    if (query.search && query.search.trim().length > 0) {
      qb.andWhere('doc.original_filename ILIKE :search', {
        search: `%${query.search.trim()}%`,
      });
    }

    const [docs, total] = await qb
      .orderBy('doc.created_at', 'DESC')
      .skip((page - 1) * limit)
      .take(limit)
      .getManyAndCount();

    return {
      items: docs.map((d) => this.toResponse(d)),
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    };
  }

  async getStatsForUser(userId: string): Promise<DocumentStatsResponse> {
    const rows = (await this.documentsRepository
      .createQueryBuilder('doc')
      .select('doc.status', 'status')
      .addSelect('COUNT(*)', 'count')
      .where('doc.user_id = :userId', { userId })
      .groupBy('doc.status')
      .getRawMany()) as Array<{ status: DocumentStatus; count: string }>;

    const stats: DocumentStatsResponse = {
      total: 0,
      uploaded: 0,
      processing: 0,
      completed: 0,
      failed: 0,
    };

    for (const row of rows) {
      const count = parseInt(row.count, 10);
      stats.total += count;
      if (row.status === DocumentStatus.UPLOADED) stats.uploaded = count;
      if (row.status === DocumentStatus.PROCESSING) stats.processing = count;
      if (row.status === DocumentStatus.COMPLETED) stats.completed = count;
      if (row.status === DocumentStatus.FAILED) stats.failed = count;
    }

    return stats;
  }

  async findOneEntityForUser(id: string, userId: string): Promise<DocumentEntity> {
    const doc = await this.documentsRepository.findOne({
      where: { id, userId },
    });

    if (!doc) {
      throw new NotFoundException('Document not found');
    }

    return doc;
  }

  async findOneForUser(id: string, userId: string): Promise<DocumentResponse> {
    const doc = await this.findOneEntityForUser(id, userId);
    return this.toResponse(doc);
  }

  async removeForUser(id: string, userId: string): Promise<{ message: string; id: string }> {
    const doc = await this.findOneEntityForUser(id, userId);
    const filePath = doc.filePath;

    // Remove any pending BullMQ job and delete DB row (cascades to document_chunks)
    await this.documentQueueService.removePendingJob(doc.id);
    await this.documentsRepository.delete({ id: doc.id, userId });

    await safeUnlink(filePath, this.uploadDir).catch((err) => {
      this.logger.warn(`Failed to unlink file ${filePath}: ${(err as Error).message}`);
    });

    this.logger.log(`Document deleted: id=${id} user=${userId}`);
    return { message: 'Document deleted successfully', id };
  }

  async retryForUser(id: string, userId: string): Promise<DocumentResponse> {
    const doc = await this.findOneEntityForUser(id, userId);

    if (doc.status !== DocumentStatus.FAILED) {
      throw new ConflictException(
        `Only FAILED documents can be retried (current status: ${doc.status}).`,
      );
    }

    doc.status = DocumentStatus.UPLOADED;
    doc.errorMessage = null;
    const saved = await this.documentsRepository.save(doc);

    await this.documentQueueService.enqueueDocumentProcessing(saved.id, userId, {
      isRetry: true,
    });

    this.logger.log(`Document re-enqueued for retry: id=${id} user=${userId}`);
    return this.toResponse(saved);
  }
}
