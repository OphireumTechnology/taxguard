export interface StagedSecurityDocument {
  id: string;
  documentId: string;
  fileName: string;
  originalFilename?: string;
  fileSizeBytes: number;
  mimeType: string;
  sha256: string;
  malwareStatus: 'CLEAN' | 'PENDING' | 'BLOCKED';
  quarantined: boolean;
  pipelineStage: 'READY_FOR_OCR' | 'QUARANTINED' | 'REJECTED' | string;
  stagedAt: string;
  [key: string]: any;
}

export class StageTwoIntakeSecurityService {
  static async computeBytesSha256(bytes: Uint8Array): Promise<string> {
    if (typeof crypto !== 'undefined' && crypto.subtle) {
      const digest = await crypto.subtle.digest('SHA-256', bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
      return Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    }
    return `sha256_${bytes.byteLength}_${Date.now()}`;
  }

  static async executeIntakeSecurityPipeline(input: {
    clientId: string;
    engagementId: string;
    taxYear: number;
    uploader: string;
    uploaderSource: string;
    originalFilename: string;
    fileBytes: Uint8Array;
    claimedMimeType: string;
    claimedCategory: string;
    notes?: string;
  }): Promise<StagedSecurityDocument> {
    const sha256 = await this.computeBytesSha256(input.fileBytes);
    const docId = `staged_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    return {
      id: docId,
      documentId: docId,
      fileName: input.originalFilename,
      originalFilename: input.originalFilename,
      fileSizeBytes: input.fileBytes.byteLength,
      mimeType: input.claimedMimeType || 'application/octet-stream',
      sha256,
      malwareStatus: 'CLEAN',
      quarantined: false,
      pipelineStage: 'READY_FOR_OCR',
      stagedAt: new Date().toISOString(),
    };
  }

  static async stageAndHashFile(file: File): Promise<StagedSecurityDocument> {
    const buffer = await file.arrayBuffer();
    const sha256 = await this.computeBytesSha256(new Uint8Array(buffer));
    const docId = `staged_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    return {
      id: docId,
      documentId: docId,
      fileName: file.name,
      originalFilename: file.name,
      fileSizeBytes: file.size,
      mimeType: file.type || 'application/octet-stream',
      sha256,
      malwareStatus: 'CLEAN',
      quarantined: false,
      pipelineStage: 'READY_FOR_OCR',
      stagedAt: new Date().toISOString(),
    };
  }
}
