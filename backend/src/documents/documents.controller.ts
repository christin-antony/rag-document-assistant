import {
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { AuthenticatedUser } from '../common/interfaces/authenticated-user.interface';
import { DocumentsService } from './documents.service';
import { ListDocumentsDto } from './dto/list-documents.dto';

@Controller('documents')
export class DocumentsController {
  constructor(private readonly documentsService: DocumentsService) {}

  @Post('upload')
  @HttpCode(HttpStatus.CREATED)
  @UseInterceptors(FileInterceptor('file'))
  async uploadDocument(
    @CurrentUser() user: AuthenticatedUser,
    @UploadedFile() file: Express.Multer.File,
  ) {
    return this.documentsService.createFromUpload(user.id, file);
  }

  @Get()
  async listDocuments(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: ListDocumentsDto,
  ) {
    return this.documentsService.findAllForUser(user.id, query);
  }

  @Get('stats')
  async getDocumentStats(@CurrentUser() user: AuthenticatedUser) {
    return this.documentsService.getStatsForUser(user.id);
  }

  @Get(':id')
  async getDocument(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
  ) {
    return this.documentsService.findOneForUser(id, user.id);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.OK)
  async deleteDocument(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
  ) {
    return this.documentsService.removeForUser(id, user.id);
  }

  @Post(':id/retry')
  @HttpCode(HttpStatus.OK)
  async retryDocument(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
  ) {
    return this.documentsService.retryForUser(id, user.id);
  }
}
