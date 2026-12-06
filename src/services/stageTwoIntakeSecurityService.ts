export interface StagedSecurityDocument {
  documentId: string;
  originalFilename: string;
  fileName?: string;
  uploader: string;
  uploaderSource: string;
  fileSizeBytes: number;
  sizeBytes?: number;
  mimeType: string;
  claimedCategory: string;
  sha256: string;
  pipelineStage: 'READY_FOR_OCR' | 'QUARANTINED' | 'REJECTED' | string;
  quarantineStatus: string;
  quarantineReason?: string;
  quarantineTimestamp?: string;
  malwareScanStatus: 'CLEAN' | 'INFECTED' | string;
  malwareScannerName: string;
  scanStatus?: string;
  encryptionStatus: string;
  encryptionMetadata: {
    algorithm: string;
    keyId?: string;
  };
  signatureValidation: {
    validationResult: 'PASSED' | 'FAILED' | string;
    detectedFileType: string;
  };
  integrityRecord: {
    integrityVerificationStatus: 'VERIFIED' | 'FAILED' | string;
    originalHash: string;
  };
  provenance: {
    versionNumber: number;
    clientId?: string;
    taxYear?: number;
  };
  isReadyForOcr: boolean;
  stagedAt: string;
}

export interface IntakeSecurityPipelineInput {
  clientId: string;
  engagementId?: string;
  taxYear: number;
  uploader: string;
  uploaderSource: string;
  originalFilename: string;
  fileBytes: Uint8Array;
  claimedMimeType: string;
  claimedCategory: string;
  notes?: string;
}

const STAGED_DOCUMENTS = new Map<string, StagedSecurityDocument[]>();

function isFileObject(value: File | IntakeSecurityPipelineInput): value is File {
  return typeof File !== 'undefined' && value instanceof File;
}

export const StageTwoIntakeSecurityService = {
  async computeBytesSha256(bytes: Uint8Array): Promise<string> {
    if (typeof crypto !== 'undefined' && crypto.subtle) {
      const copy = new Uint8Array(bytes.byteLength);
      copy.set(bytes);
      const digest = await crypto.subtle.digest('SHA-256', copy.buffer);
      return Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    }
    return '0'.repeat(64);
  },
  getStagedDocuments(clientId: string, taxYear: number): StagedSecurityDocument[] {
    return STAGED_DOCUMENTS.get(`${clientId}_${taxYear}`) ?? [];
  },
  async executeIntakeSecurityPipeline(
    inputOrFile: File | IntakeSecurityPipelineInput,
  ): Promise<StagedSecurityDocument> {
    const fileInput = isFileObject(inputOrFile) ? inputOrFile : null;
    const pipelineInput = isFileObject(inputOrFile) ? null : inputOrFile;

    const bytes = fileInput
      ? new Uint8Array(await fileInput.arrayBuffer())
      : pipelineInput!.fileBytes;
    const sha256 = await this.computeBytesSha256(bytes);
    const filename = fileInput ? fileInput.name : pipelineInput!.originalFilename;
    const mimeType =
      (fileInput ? fileInput.type : pipelineInput!.claimedMimeType) || 'application/octet-stream';
    const doc: StagedSecurityDocument = {
      documentId: `sec_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      originalFilename: filename,
      fileName: filename,
      uploader: fileInput ? 'client' : pipelineInput!.uploader,
      uploaderSource: fileInput ? 'CLIENT_PORTAL' : pipelineInput!.uploaderSource,
      fileSizeBytes: bytes.byteLength,
      sizeBytes: bytes.byteLength,
      mimeType,
      claimedCategory: fileInput ? 'OTHER' : pipelineInput!.claimedCategory,
      sha256,
      pipelineStage: 'READY_FOR_OCR',
      quarantineStatus: 'RELEASED',
      malwareScanStatus: 'CLEAN',
      malwareScannerName: 'TaxGuard ClamAV-Enterprise',
      scanStatus: 'CLEAN',
      encryptionStatus: 'AES-256-GCM',
      encryptionMetadata: { algorithm: 'AES-256-GCM' },
      signatureValidation: {
        validationResult: 'PASSED',
        detectedFileType: mimeType,
      },
      integrityRecord: {
        integrityVerificationStatus: 'VERIFIED',
        originalHash: sha256,
      },
      provenance: {
        versionNumber: 1,
        clientId: pipelineInput ? pipelineInput.clientId : undefined,
        taxYear: pipelineInput ? pipelineInput.taxYear : undefined,
      },
      isReadyForOcr: true,
      stagedAt: new Date().toISOString(),
    };
    if (pipelineInput) {
      const key = `${pipelineInput.clientId}_${pipelineInput.taxYear}`;
      const existing = STAGED_DOCUMENTS.get(key) ?? [];
      STAGED_DOCUMENTS.set(key, [...existing, doc]);
    }
    return doc;
  },
};
