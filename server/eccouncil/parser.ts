import path from 'node:path';
import { pathToFileURL } from 'node:url';
import mammoth from 'mammoth';
import type { ExtractedPageContent } from '../../src/types/eccouncil.ts';

export interface ParsedResourceResult {
  success: boolean;
  filename: string;
  fileType: string;
  language?: string;
  isScript: boolean;
  pages: ExtractedPageContent[];
  rawText: string;
  error?: string;
}

const SCRIPT_EXTENSIONS: Record<string, { fileType: string; language: string }> = {
  '.py': { fileType: 'Python Script', language: 'Python' },
  '.sh': { fileType: 'Bash Script', language: 'Bash' },
  '.bash': { fileType: 'Bash Script', language: 'Bash' },
  '.zsh': { fileType: 'Shell Script', language: 'Shell' },
  '.ps1': { fileType: 'PowerShell Script', language: 'PowerShell' },
  '.psm1': { fileType: 'PowerShell Module', language: 'PowerShell' },
  '.js': { fileType: 'JavaScript', language: 'JavaScript' },
  '.mjs': { fileType: 'JavaScript', language: 'JavaScript' },
  '.ts': { fileType: 'TypeScript', language: 'TypeScript' },
  '.rb': { fileType: 'Ruby Script', language: 'Ruby' },
  '.pl': { fileType: 'Perl Script', language: 'Perl' },
  '.php': { fileType: 'PHP Source', language: 'PHP' },
  '.go': { fileType: 'Go Source', language: 'Go' },
  '.c': { fileType: 'C Source', language: 'C' },
  '.cpp': { fileType: 'C++ Source', language: 'C++' },
  '.sql': { fileType: 'SQL Script', language: 'SQL' },
};

const TEXT_EXTENSIONS: Record<string, string> = {
  '.txt': 'Plain Text',
  '.md': 'Markdown',
  '.markdown': 'Markdown',
  '.csv': 'CSV Dataset',
  '.json': 'JSON',
  '.yaml': 'YAML',
  '.yml': 'YAML',
  '.xml': 'XML',
  '.conf': 'Configuration',
  '.cfg': 'Configuration',
  '.ini': 'Configuration',
  '.log': 'Log Output',
};

const IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.bmp', '.tif', '.tiff']);

export function sanitizeOriginalFilename(rawName: string): string {
  const base = path.basename(rawName || 'untitled.txt').replace(/[\0\r\n]/g, '');
  return base || 'untitled.txt';
}

function detectHeadingFromLines(lines: string[], fallback: string): string {
  for (const raw of lines.slice(0, 12)) {
    const line = raw.trim();
    if (!line) {
      continue;
    }
    const mdMatch = line.match(/^#{1,4}\s+(.{3,90})$/);
    if (mdMatch) {
      return mdMatch[1].trim();
    }
    if (
      line.length >= 4 &&
      line.length <= 80 &&
      (/^(\d+(\.\d+)*)\s+[A-Z]/.test(line) ||
        /^[A-Z][A-Z0-9\s\-:/()]{4,70}$/.test(line) ||
        /^(Chapter|Module|Lab|Section|Phase|Step|Methodology)\b/i.test(line))
    ) {
      return line;
    }
  }
  return fallback;
}

function splitTextIntoPages(text: string, charsPerPage = 2400): ExtractedPageContent[] {
  const normalized = text.replace(/\r\n/g, '\n').trim();
  if (!normalized) {
    return [];
  }

  // Split by explicit Markdown major headings or form-feeds first when sensible
  const rawChunks: string[] = [];
  const lines = normalized.split('\n');
  let buffer: string[] = [];
  let currentLength = 0;

  for (const line of lines) {
    const isMajorHeading = /^#{1,2}\s+\S/.test(line.trim());
    if (
      (isMajorHeading && currentLength > 400) ||
      currentLength + line.length + 1 > charsPerPage
    ) {
      if (buffer.length > 0) {
        rawChunks.push(buffer.join('\n').trim());
        buffer = [];
        currentLength = 0;
      }
    }
    buffer.push(line);
    currentLength += line.length + 1;
  }
  if (buffer.length > 0) {
    rawChunks.push(buffer.join('\n').trim());
  }

  return rawChunks
    .filter((c) => c.length > 0)
    .map((chunk, idx) => ({
      pageNumber: idx + 1,
      sectionHeading: detectHeadingFromLines(chunk.split('\n'), `Section ${idx + 1}`),
      text: chunk,
    }));
}

async function extractPdfPages(buffer: Buffer): Promise<{
  pages: ExtractedPageContent[];
  error?: string;
}> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const workerPath = path.resolve(
    process.cwd(),
    'node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs',
  );
  if (pdfjs.GlobalWorkerOptions) {
    pdfjs.GlobalWorkerOptions.workerSrc = pathToFileURL(workerPath).href;
  }

  const loadingTask = pdfjs.getDocument({
    data: new Uint8Array(buffer),
    verbosity: 0,
    useSystemFonts: true,
    disableFontFace: true,
  });

  const pdfDoc = await loadingTask.promise;
  const pages: ExtractedPageContent[] = [];

  try {
    for (let pageNum = 1; pageNum <= pdfDoc.numPages; pageNum += 1) {
      const page = await pdfDoc.getPage(pageNum);
      const textContent = await page.getTextContent();

      let lastY: number | null = null;
      const parts: string[] = [];
      for (const item of textContent.items) {
        if (!('str' in item)) {
          continue;
        }
        const y = Array.isArray(item.transform) ? item.transform[5] : null;
        if (lastY !== null && y !== null && Math.abs(y - lastY) > 4) {
          parts.push('\n');
        } else if (parts.length > 0 && !parts[parts.length - 1].endsWith('\n')) {
          parts.push(' ');
        }
        parts.push(item.str);
        if (y !== null) {
          lastY = y;
        }
      }

      const pageText = parts
        .join('')
        .replace(/[ \t]+\n/g, '\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim();

      if (pageText) {
        pages.push({
          pageNumber: pageNum,
          sectionHeading: detectHeadingFromLines(
            pageText.split('\n'),
            `Page ${pageNum}`,
          ),
          text: pageText,
        });
      }
    }
  } finally {
    await loadingTask.destroy();
  }

  if (pages.length === 0) {
    return {
      pages: [],
      error:
        'PDF contains no extractable text layer (it may be a scanned or image-only PDF). Upload page images for OCR or provide a text-searchable PDF.',
    };
  }

  return { pages };
}

async function extractDocxPages(buffer: Buffer): Promise<ExtractedPageContent[]> {
  const result = await mammoth.extractRawText({ buffer });
  const text = (result.value || '').trim();
  if (!text) {
    return [];
  }
  return splitTextIntoPages(text, 2400);
}

async function extractImageOcr(buffer: Buffer): Promise<{
  text: string;
  error?: string;
}> {
  const tesseract = await import('tesseract.js');
  let worker: Awaited<ReturnType<typeof tesseract.createWorker>> | null = null;
  try {
    const workerPromise = tesseract.createWorker('eng');
    const timeoutPromise = new Promise<never>((_, reject) => {
      setTimeout(() => reject(new Error('OCR initialization timed out after 25s.')), 25000);
    });
    worker = await Promise.race([workerPromise, timeoutPromise]);

    const recognizePromise = worker.recognize(buffer);
    const recTimeout = new Promise<never>((_, reject) => {
      setTimeout(() => reject(new Error('OCR recognition timed out after 25s.')), 25000);
    });
    const result = await Promise.race([recognizePromise, recTimeout]);
    const text = (result.data?.text || '').trim();
    if (!text) {
      return {
        text: '',
        error: 'OCR completed but no readable text was detected in the image.',
      };
    }
    return { text };
  } catch (err) {
    return {
      text: '',
      error:
        err instanceof Error
          ? `OCR processing failed: ${err.message}`
          : 'OCR processing failed.',
    };
  } finally {
    if (worker) {
      try {
        await worker.terminate();
      } catch {
        // Ignore teardown error
      }
    }
  }
}

export async function parseUploadedResource(params: {
  filename: string;
  mimeType: string;
  buffer: Buffer;
}): Promise<ParsedResourceResult> {
  const filename = sanitizeOriginalFilename(params.filename);
  const ext = path.extname(filename).toLowerCase();

  try {
    if (ext === '.pdf' || params.mimeType === 'application/pdf') {
      const pdfResult = await extractPdfPages(params.buffer);
      if (pdfResult.error || pdfResult.pages.length === 0) {
        return {
          success: false,
          filename,
          fileType: 'PDF Document',
          isScript: false,
          pages: [],
          rawText: '',
          error: pdfResult.error || 'Failed to extract text from PDF.',
        };
      }
      const rawText = pdfResult.pages
        .map((p) => `[Page ${p.pageNumber}]\n${p.text}`)
        .join('\n\n');
      return {
        success: true,
        filename,
        fileType: 'PDF Document',
        isScript: false,
        pages: pdfResult.pages,
        rawText,
      };
    }

    if (
      ext === '.docx' ||
      params.mimeType ===
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    ) {
      const pages = await extractDocxPages(params.buffer);
      if (pages.length === 0) {
        return {
          success: false,
          filename,
          fileType: 'DOCX Document',
          isScript: false,
          pages: [],
          rawText: '',
          error: 'DOCX document contained no readable text.',
        };
      }
      return {
        success: true,
        filename,
        fileType: 'DOCX Document',
        isScript: false,
        pages,
        rawText: pages.map((p) => p.text).join('\n\n'),
      };
    }

    if (IMAGE_EXTENSIONS.has(ext) || params.mimeType.startsWith('image/')) {
      const ocr = await extractImageOcr(params.buffer);
      if (ocr.error || !ocr.text) {
        return {
          success: false,
          filename,
          fileType: 'Image (OCR)',
          isScript: false,
          pages: [],
          rawText: '',
          error: ocr.error || 'Image OCR produced no text.',
        };
      }
      return {
        success: true,
        filename,
        fileType: 'Image (OCR)',
        isScript: false,
        pages: [
          {
            pageNumber: 1,
            sectionHeading: `OCR Extract: ${filename}`,
            text: ocr.text,
          },
        ],
        rawText: ocr.text,
      };
    }

    // Check for null bytes to avoid ingesting unsupported binary formats as text
    const sample = params.buffer.subarray(0, Math.min(params.buffer.length, 4096));
    if (sample.includes(0)) {
      return {
        success: false,
        filename,
        fileType: ext ? ext.toUpperCase().slice(1) : 'Binary',
        isScript: false,
        pages: [],
        rawText: '',
        error: `Unsupported binary format (${ext || params.mimeType}). Upload PDF, DOCX, text, source code, or PNG/JPG images.`,
      };
    }

    const decoded = params.buffer.toString('utf8').trim();
    if (!decoded) {
      return {
        success: false,
        filename,
        fileType: TEXT_EXTENSIONS[ext] || SCRIPT_EXTENSIONS[ext]?.fileType || 'Text',
        isScript: Boolean(SCRIPT_EXTENSIONS[ext]),
        pages: [],
        rawText: '',
        error: 'Uploaded file is empty.',
      };
    }

    const scriptMeta = SCRIPT_EXTENSIONS[ext];
    const shebangIsScript =
      !scriptMeta && /^#!\/.*(python|bash|sh|pwsh|powershell|node|ruby|perl)/i.test(decoded);
    const detectedLanguage =
      scriptMeta?.language ||
      (shebangIsScript
        ? decoded.split('\n')[0].toLowerCase().includes('python')
          ? 'Python'
          : 'Bash'
        : undefined);

    const fileType =
      scriptMeta?.fileType ||
      TEXT_EXTENSIONS[ext] ||
      (shebangIsScript ? 'Shell Script' : 'Source / Text');

    if (ext === '.json') {
      try {
        const pretty = JSON.stringify(JSON.parse(decoded), null, 2);
        const pages = splitTextIntoPages(pretty, 2400);
        return {
          success: true,
          filename,
          fileType,
          isScript: false,
          pages,
          rawText: pretty,
        };
      } catch {
        // Fall through with raw text
      }
    }

    const pages = splitTextIntoPages(decoded, 2400);
    return {
      success: true,
      filename,
      fileType,
      language: detectedLanguage,
      isScript: Boolean(scriptMeta || shebangIsScript),
      pages,
      rawText: decoded,
    };
  } catch (err) {
    return {
      success: false,
      filename,
      fileType: ext ? ext.toUpperCase().slice(1) : 'Unknown',
      isScript: Boolean(SCRIPT_EXTENSIONS[ext]),
      pages: [],
      rawText: '',
      error: err instanceof Error ? err.message : 'Failed to parse resource file.',
    };
  }
}
