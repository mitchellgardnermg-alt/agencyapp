import { describe, expect, it } from "vitest";
import { notificationIdFromForm } from "./notifications-read";

describe("notificationIdFromForm", () => {
  it("marks every unread row when Mark all read sends no id", () => {
    expect(notificationIdFromForm(null)).toBeNull();
    expect(notificationIdFromForm("")).toBeNull();
  });

  it("keeps a single notification id", () => {
    expect(notificationIdFromForm("42")).toBe(42);
    expect(notificationIdFromForm("0")).toBeNull();
    expect(notificationIdFromForm("nope")).toBeNull();
  });
});
