import { describe, expect, it } from "vitest";
import {
  agencyCompleteness,
  agencyProfileSchema,
  avatarExtension,
  clientAddresses,
  clientCompleteness,
  clientProfileSchema,
  firstFieldErrors,
  preferredAreas,
  workerAddress,
  workerCompleteness,
  workerEmergency,
  workerProfileSchema,
  compactPostal,
  isPhoneNumber,
} from "./profile";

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
    expect(workerEmergency(parsed)).toEqual({ name: "Alex Worker", phone: "07900000000", relationship: null });
  });

  it("keeps optional worker profile fields and rejects an underage date of birth", () => {
    const parsed = workerProfileSchema.parse({
      name: "Test Worker",
      phone: "",
      line1: "",
      city: "",
      postcode: "",
      emergencyName: "",
      emergencyPhone: "",
      emergencyRelationship: "Partner",
      areas: "Southwark, City, Southwark",
      maxTravel: "12.5",
      dateOfBirth: "2000-04-02",
    });
    expect(workerEmergency(parsed).relationship).toBe("Partner");
    expect(preferredAreas(parsed)).toEqual(["Southwark", "City"]);
    expect(parsed.maxTravel).toBe("12.5");
    expect(workerProfileSchema.safeParse({
      name: "Test Worker",
      dateOfBirth: "2015-01-01",
    }).success).toBe(false);
  });

  it("requires a client contact name and email", () => {
    expect(clientProfileSchema.safeParse({ contact: "R", phone: "", email: "not-an-email" }).success).toBe(false);
    expect(clientProfileSchema.parse({
      company: "River Kitchen Ltd",
      contact: "River Kitchen",
      phone: "02079460000",
      email: "desk@river.example",
    }).email).toBe("desk@river.example");
  });

  it("requires a company name and copies the company address when billing is the same", () => {
    expect(clientProfileSchema.safeParse({
      company: "R",
      contact: "River Kitchen",
      phone: "",
      email: "desk@river.example",
    }).success).toBe(false);
    const parsed = clientProfileSchema.parse({
      company: "River Kitchen Ltd",
      contact: "River Kitchen",
      phone: "02079460000",
      email: "Desk@River.example",
      line1: "1 Bankside",
      city: "London",
      postcode: "se1 9tg",
      billingSame: "on",
      billingLine1: "Ignore me",
    });
    const addresses = clientAddresses(parsed);
    expect(parsed.email).toBe("desk@river.example");
    expect(addresses.address).toEqual({ line1: "1 Bankside", city: "London", postcode: "SE1 9TG" });
    expect(addresses.billing).toEqual(addresses.address);
  });

  it("keeps a separate billing address when the client says so", () => {
    const parsed = clientProfileSchema.parse({
      company: "River Kitchen Ltd",
      contact: "River Kitchen",
      email: "desk@river.example",
      line1: "1 Bankside",
      city: "London",
      postcode: "SE1 9TG",
      billingLine1: "Accounts, 9 Ledger Lane",
      billingCity: "London",
      billingPostcode: "ec2a 1aa",
    });
    expect(clientAddresses(parsed).billing.postcode).toBe("EC2A 1AA");
  });

  it("accepts the agency's own contact details", () => {
    const parsed = agencyProfileSchema.parse({
      legalName: "Harbour Hospitality Ltd",
      displayName: "Harbour",
      phone: "02079460000",
      email: "Desk@Harbour.example",
      address: "1 Wharf Lane\nLondon",
      vatNumber: "GB123456789",
    });
    expect(parsed.email).toBe("desk@harbour.example");
    expect(agencyProfileSchema.safeParse({ legalName: "H", displayName: "Harbour", email: "not-an-email" }).success).toBe(false);
  });

  it("names the profile fields a worker, client and agency still need to fill", () => {
    expect(workerCompleteness({
      name: "Sam Worker",
      phone: "",
      line1: "1 High Street",
      city: "",
      postcode: "SW1A 1AA",
      emergencyName: "Alex",
      emergencyPhone: "",
      dateOfBirth: "",
      hasPhoto: false,
      hasRightToWork: false,
      hasFoodHygiene: true,
    }).missing).toEqual(["Phone", "City", "Emergency phone", "Date of birth", "Profile photo", "Right to work"]);

    expect(clientCompleteness({
      company: "River Kitchen",
      line1: "",
      city: "London",
      postcode: "",
      contact: "River",
      phone: "",
      email: "desk@river.example",
      billingComplete: false,
    }).missing).toEqual(["Company address", "Phone", "Billing address"]);

    expect(agencyCompleteness({
      legalName: "Harbour Hospitality Ltd",
      displayName: "Harbour",
      phone: "",
      email: "",
      address: "1 Wharf Lane",
      hasLogo: false,
    }).missing).toEqual(["Phone", "Email", "Logo"]);
  });

  it("puts the first validation message on the field that failed", () => {
    const parsed = workerProfileSchema.safeParse({ name: "A" });
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      expect(firstFieldErrors(parsed.error).name).toBe("Enter your full name");
    }
  });

  it("rejects a phone that is not a phone number", () => {
    expect(workerProfileSchema.safeParse({ name: "Test Worker", phone: "not a phone!!" }).success).toBe(false);
    expect(workerProfileSchema.safeParse({ name: "Test Worker", emergencyPhone: "call me" }).success).toBe(false);
    expect(clientProfileSchema.safeParse({
      company: "River Kitchen Ltd",
      contact: "River Kitchen",
      phone: "not a phone!!",
      email: "desk@river.example",
    }).success).toBe(false);
    expect(agencyProfileSchema.safeParse({
      legalName: "Harbour Hospitality Ltd",
      displayName: "Harbour",
      phone: "abc",
      email: "",
    }).success).toBe(false);
    expect(isPhoneNumber("07123 456789")).toBe(true);
    expect(isPhoneNumber("+44 (0)20 7946 0000")).toBe(true);
    expect(isPhoneNumber("")).toBe(true);
    expect(isPhoneNumber("123")).toBe(false);
  });

  it("stores an empty address or emergency contact as {}", () => {
    expect(compactPostal("", "", "")).toEqual({});
    expect(compactPostal("1 High Street", "", "")).toEqual({ line1: "1 High Street", city: null, postcode: null });
    const parsed = workerProfileSchema.parse({ name: "Test Worker" });
    expect(workerAddress(parsed)).toEqual({});
    expect(workerEmergency(parsed)).toEqual({});
    const client = clientProfileSchema.parse({
      company: "River Kitchen Ltd",
      contact: "River Kitchen",
      email: "desk@river.example",
    });
    expect(clientAddresses(client)).toEqual({ address: {}, billing: {} });
  });

  it("accepts a profile photo as PNG, JPEG or WebP under 2 MB", () => {
    expect(avatarExtension("image/jpeg", 1000)).toBe("jpg");
    expect(avatarExtension("image/png", 2 * 1024 * 1024)).toBe("png");
    expect(avatarExtension("image/webp", 2 * 1024 * 1024 + 1)).toBeNull();
    expect(avatarExtension("image/gif", 1000)).toBeNull();
  });
});
