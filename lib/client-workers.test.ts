import { describe, expect, it } from "vitest";
import { clientAssignedWorkerSchema, workerNames } from "./client-workers";

describe("client assigned workers", () => {
  it("accepts the details a venue needs on the day", () => {
    const worker = clientAssignedWorkerSchema.parse({
      name: "Test Worker",
      role: "Bartender",
      phone: "07123456789",
      photoPath: "1/user/photo.jpg",
      rightToWork: "verified",
      foodHygiene: "verified",
      qualifications: [{ type: "personal_licence", status: "verified", expiresOn: "2027-01-01" }],
    });
    expect(worker.phone).toBe("07123456789");
    expect(worker.qualifications[0]?.type).toBe("personal_licence");
    expect(workerNames([worker, "Other"])).toBe("Test Worker, Other");
  });

  it("does not require private fields", () => {
    expect(clientAssignedWorkerSchema.safeParse({
      name: "Test Worker",
      role: "Chef",
      rightToWork: "verified",
      foodHygiene: "pending",
    }).success).toBe(true);
  });
});
