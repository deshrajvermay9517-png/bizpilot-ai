declare module 'pdf-parse' {
  export class PDFParse {
    constructor(options: { data: Uint8Array });
    getText(): Promise<{
      pages: Array<{ num: number; text: string }>;
    }>;
    destroy(): Promise<void>;
  }
}
