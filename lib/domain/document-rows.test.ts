import { describe, expect, it } from "vitest";
import { currentDocuments, supersededRejected } from "./document-rows";

describe("right to work rows", () => {
  const rows = [
    { id: 3, document_type: "right_to_work", status: "verified" },
    { id: 2, document_type: "right_to_work", status: "rejected" },
    { id: 1, document_type: "right_to_work", status: "rejected" },
  ];

  it("keeps the current evidence and hides superseded rejected rows", () => {
    expect(currentDocuments(rows).map((row) => row.id)).toEqual([3]);
    expect(supersededRejected(rows).map((row) => row.id)).toEqual([2, 1]);
  });

  it("still shows a rejected row when nothing newer exists", () => {
    expect(currentDocuments([{ id: 1, document_type: "right_to_work", status: "rejected" }]).map((row) => row.id)).toEqual([1]);
  });
});
