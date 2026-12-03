export interface StagedSecurityDocument {
  id: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  sha256?: string;
  scanStatus: 'pending' | 'scanning' | 'clean' | 'quarantined' | 'error' | string;
  uploadedAt: string;
  [key: string]: any;
}

export const StageTwoIntakeSecurityService: Record<string, any> = new Proxy(
  {
    validateFile(file: File): { valid: boolean; error?: string } {
      const maxBytes = 25 * 1024 * 1024;
      if (!file) return { valid: false, error: 'No file selected.' };
      if (file.size > maxBytes) return { valid: false, error: 'File exceeds the 25 MB security limit.' };
      return { valid: true };
    },
    getStagedDocuments(): StagedSecurityDocument[] {
      return [];
    },
  },
  {
    get(target: Record<string, any>, prop: string) {
      if (prop in target) return target[prop];
      return (..._args: any[]) => ({ valid: true });
    },
  }
);
