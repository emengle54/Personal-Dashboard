export interface IndexFolderInput {
  path: string;
}

export interface IndexFolderResult {
  indexedCount: number;
  skippedCount: number;
  errors: string[];
}
