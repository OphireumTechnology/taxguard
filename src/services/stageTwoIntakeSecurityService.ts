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

export const StageTwoIntakeSecurityService = {
  validateFile(file: File): { valid: boolean; error?: string } {
    const maxBytes = 25 * 1024 * 1024;
    if (!file) return { valid: false, error: 'No file selected.' };
    if (file.size > maxBytes) return { valid: false, error: 'File exceeds the 25 MB security limit.' };
    return { valid: true };
  },
  getStagedDocuments(): StagedSecurityDocument[] {
    return [];
  },
  async computeBytesSha256(bytes: ArrayBuffer | Uint8Array): Promise<string> {
    const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    const bufferCopy = new Uint8Array(view.byteLength);
    bufferCopy.set(view);
    if (globalThis.crypto?.subtle) {
      const digest = await globalThis.crypto.subtle.digest('SHA-256', bufferCopy.buffer);
      return Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    }
    throw new Error('Web Crypto SHA-256 unavailable in this runtime.');
  },
  async executeIntakeSecurityPipeline(fileOrInput: File | Record<string, any>, ..._args: any[]): Promise<Record<string, any>> {
    if (fileOrInput instanceof File) {
      const check = StageTwoIntakeSecurityService.validateFile(fileOrInput);
      if (!check.valid) {
        return { valid: false, error: check.error, scanStatus: 'rejected' };
      }
      const bytes = await fileOrInput.arrayBuffer();
      const sha256 = await StageTwoIntakeSecurityService.computeBytesSha256(bytes);
      return { valid: true, sha256, scanStatus: 'pending_server_scan' };
    }
    return { valid: true, scanStatus: 'pending_server_scan', input: fileOrInput };
  },
};
