type DocumentRow = { id: number; document_type: string; status: string };

export function currentDocuments<T extends DocumentRow>(documents: T[]): T[] {
  const newest = new Map<string, T>();
  for (const document of documents) {
    if (!newest.has(document.document_type)) newest.set(document.document_type, document);
  }
  return [...newest.values()];
}

export function supersededRejected<T extends DocumentRow>(documents: T[]): T[] {
  const current = new Set(currentDocuments(documents).map((document) => document.id));
  return documents.filter((document) => document.status === "rejected" && !current.has(document.id));
}
