import { Injectable, Logger } from '@nestjs/common';
import * as fs from 'fs';
import * as mammoth from 'mammoth';
import pdfParse from 'pdf-parse';
import { ExtractedPage } from '../interfaces/processing-job.interface';

interface PdfTextItem {
  str?: string;
  hasEOL?: boolean;
}

interface PdfPageData {
  pageIndex?: number;
  getTextContent: (options?: Record<string, unknown>) => Promise<{ items: PdfTextItem[] }>;
}

@Injectable()
export class TextExtractionService {
  private readonly logger = new Logger(TextExtractionService.name);

  async extract(filePath: string, fileType: string): Promise<ExtractedPage[]> {
    const normalizedType = fileType.toLowerCase();

    if (!fs.existsSync(filePath)) {
      throw new Error('Uploaded file could not be found on disk for processing.');
    }

    let pages: ExtractedPage[];
    switch (normalizedType) {
      case 'pdf':
        pages = await this.extractPdf(filePath);
        break;
      case 'docx':
        pages = await this.extractDocx(filePath);
        break;
      case 'txt':
        pages = await this.extractTxt(filePath);
        break;
      default:
        throw new Error(`Unsupported document type for extraction: ${fileType}`);
    }

    const nonEmptyPages = pages
      .map((page) => ({
        pageNumber: page.pageNumber,
        text: this.normalizeText(page.text),
      }))
      .filter((page) => page.text.length > 0);

    if (nonEmptyPages.length === 0) {
      throw new Error(
        'No readable text could be extracted from the document (it may be empty or scanned).',
      );
    }

    return nonEmptyPages;
  }

  private async extractPdf(filePath: string): Promise<ExtractedPage[]> {
    const buffer = await fs.promises.readFile(filePath);
    const pages: ExtractedPage[] = [];

    try {
      await pdfParse(buffer, {
        pagerender: async (pageData: PdfPageData) => {
          const content = await pageData.getTextContent({
            normalizeWhitespace: false,
            disableCombineTextItems: false,
          });

          let pageText = '';
          for (const item of content.items) {
            if (!item.str) continue;
            pageText += item.str;
            pageText += item.hasEOL ? '\n' : ' ';
          }

          const pageNumber =
            typeof pageData.pageIndex === 'number'
              ? pageData.pageIndex + 1
              : pages.length + 1;

          pages.push({ pageNumber, text: pageText });
          return pageText;
        },
      });
    } catch (err) {
      this.logger.warn(`PDF extraction failed for ${filePath}: ${(err as Error).message}`);
      throw new Error('Failed to parse PDF file. The file may be corrupted or encrypted.');
    }

    return pages;
  }

  private async extractDocx(filePath: string): Promise<ExtractedPage[]> {
    try {
      const result = await mammoth.extractRawText({ path: filePath });
      return [{ pageNumber: null, text: result.value ?? '' }];
    } catch (err) {
      this.logger.warn(`DOCX extraction failed for ${filePath}: ${(err as Error).message}`);
      throw new Error('Failed to parse DOCX file. The file may be corrupted.');
    }
  }

  private async extractTxt(filePath: string): Promise<ExtractedPage[]> {
    try {
      const raw = await fs.promises.readFile(filePath, 'utf-8');
      // Strip UTF-8 BOM if present
      const text = raw.replace(/^\uFEFF/, '');
      return [{ pageNumber: null, text }];
    } catch (err) {
      this.logger.warn(`TXT extraction failed for ${filePath}: ${(err as Error).message}`);
      throw new Error('Failed to read TXT file.');
    }
  }

  private normalizeText(text: string): string {
    return text
      .replace(/\r\n/g, '\n')
      .replace(/\r/g, '\n')
      .replace(/[ \t]+\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .replace(/[ \t]{2,}/g, ' ')
      .trim();
  }
}
