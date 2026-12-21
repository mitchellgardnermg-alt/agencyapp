import { describe, expect, it } from "vitest";
import { clientProfileSchema, workerAddress, workerEmergency, workerProfileSchema } from "./profile";

describe("profile edits", () => {
  it("accepts worker contact details and uppercases the postcode", () => {
    const parsed = workerProfileSchema.parse({
      name: "Test Worker",
      phone: "07123456789",
      line1: "12 High Street",
      city: "London",
      postcode: "sw1a 1aa",
      emergencyName: "Alex Worker",
      emergencyPhone: "07900000000",
    });
    expect(workerAddress(parsed).postcode).toBe("SW1A 1AA");
    expect(workerEmergency(parsed)).toEqual({ name: "Alex Worker", phone: "07900000000" });
  });

  it("requires a client contact name and email", () => {
    expect(clientProfileSchema.safeParse({ contact: "R", phone: "", email: "not-an-email" }).success).toBe(false);
    expect(clientProfileSchema.parse({ contact: "River Kitchen", phone: "02079460000", email: "desk@river.example" }).email)
      .toBe("desk@river.example");
  });
});
