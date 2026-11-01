/**
 * pdfjs ships no types for its worker module, which `houseClerk.ts` imports
 * only for the side effect of registering the parser in-process.
 */
declare module 'pdfjs-dist/legacy/build/pdf.worker.mjs';
