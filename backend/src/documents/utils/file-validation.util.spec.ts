import { BadRequestException } from '@nestjs/common';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
  resolveSupportedFile,
  sanitizeOriginalFilename,
  verifyFileSignature,
} from './file-validation.util';

describe('file-validation.util', () => {
  let tmpDir: string;

  beforeEach(async () => {
    tmpDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'rag-fileval-'));
  });

  afterEach(async () => {
    await fs.promises.rm(tmpDir, { recursive: true, force: true });
  });

  describe('resolveSupportedFile', () => {
    it('accepts valid PDF, DOCX, and TXT extension + MIME combinations', () => {
      expect(resolveSupportedFile('report.pdf', 'application/pdf')).toEqual({
        fileType: 'pdf',
        extension: '.pdf',
      });
      expect(
        resolveSupportedFile(
          'spec.DOCX',
          'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        ),
      ).toEqual({
        fileType: 'docx',
        extension: '.docx',
      });
      expect(resolveSupportedFile('notes.txt', 'text/plain')).toEqual({
        fileType: 'txt',
        extension: '.txt',
      });
    });

    it('rejects unsupported extensions and spoofed MIME types', () => {
      expect(() => resolveSupportedFile('evil.exe', 'application/pdf')).toThrow(
        BadRequestException,
      );
      expect(() => resolveSupportedFile('report.pdf', 'text/plain')).toThrow(
        BadRequestException,
      );
      expect(() => resolveSupportedFile('script.js', 'application/javascript')).toThrow(
        BadRequestException,
      );
    });
  });

  describe('sanitizeOriginalFilename', () => {
    it('strips directory traversal segments and invalid characters', () => {
      expect(sanitizeOriginalFilename('../../etc/passwd')).toBe('passwd');
      expect(sanitizeOriginalFilename('my:bad*file?.pdf')).toBe('my_bad_file_.pdf');
    });
  });

  describe('verifyFileSignature', () => {
    it('accepts genuine PDF header and rejects fake PDF content', async () => {
      const validPdf = path.join(tmpDir, 'valid.pdf');
      const fakePdf = path.join(tmpDir, 'fake.pdf');
      await fs.promises.writeFile(validPdf, '%PDF-1.7\n1 0 obj');
      await fs.promises.writeFile(fakePdf, 'not really a pdf');

      await expect(verifyFileSignature(validPdf, 'pdf')).resolves.toBeUndefined();
      await expect(verifyFileSignature(fakePdf, 'pdf')).rejects.toThrow(BadRequestException);
    });

    it('accepts genuine DOCX zip header and rejects non-zip content', async () => {
      const validDocx = path.join(tmpDir, 'valid.docx');
      const fakeDocx = path.join(tmpDir, 'fake.docx');
      await fs.promises.writeFile(validDocx, Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00]));
      await fs.promises.writeFile(fakeDocx, 'plain text');

      await expect(verifyFileSignature(validDocx, 'docx')).resolves.toBeUndefined();
      await expect(verifyFileSignature(fakeDocx, 'docx')).rejects.toThrow(BadRequestException);
    });

    it('rejects binary null-byte TXT files and empty files', async () => {
      const binTxt = path.join(tmpDir, 'bin.txt');
      const emptyTxt = path.join(tmpDir, 'empty.txt');
      await fs.promises.writeFile(binTxt, Buffer.from([0x41, 0x00, 0x42]));
      await fs.promises.writeFile(emptyTxt, '');

      await expect(verifyFileSignature(binTxt, 'txt')).rejects.toThrow(BadRequestException);
      await expect(verifyFileSignature(emptyTxt, 'txt')).rejects.toThrow(BadRequestException);
    });
  });
});
