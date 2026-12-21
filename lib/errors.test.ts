import { describe, expect, it } from "vitest";
import { friendlyError, missingDatabaseChange, must } from "./errors";

describe("friendlyError", () => {
  it("maps unique, foreign-key and check failures", () => {
    expect(friendlyError({ code: "23505", message: 'duplicate key value violates unique constraint "job_roles_agency_id_name_key"' })).toBe("That already exists");
    expect(friendlyError({ code: "23503", message: "insert or update violates foreign key constraint" })).toBe("That record is in use");
    expect(friendlyError({ code: "23514", message: "new row violates check constraint" })).toBe("That value is not allowed");
  });

  it("hides permission and PostgREST failures", () => {
    expect(friendlyError({ code: "42501", message: "permission denied for table bookings" })).toBe("Something went wrong, please try again");
    expect(friendlyError({ code: "PGRST200", message: "Could not find a relationship between 'timesheets' and 'venues'" })).toBe("Something went wrong, please try again");
  });

  it("keeps messages raised by our own functions", () => {
    expect(friendlyError({ code: "P0001", message: "This offer is no longer open" })).toBe("This offer is no longer open");
    expect(friendlyError({ code: "P0001", message: "No billable hours" })).toBe("No billable hours");
  });

  it("recognises the same failures when only the message is present", () => {
    expect(friendlyError({ message: 'duplicate key value violates unique constraint "shift_offers_shift_position_id_worker_id_key"' })).toBe("That already exists");
    expect(friendlyError({ message: "Invalid login credentials" })).toBe("Invalid login credentials");
  });
});

describe("missingDatabaseChange", () => {
  it("recognises a function or column the database does not have yet", () => {
    expect(missingDatabaseChange({ code: "PGRST202", message: "Could not find the function public.update_own_worker_profile" })).toBe(true);
    expect(missingDatabaseChange({ code: "42703", message: "column workers.date_of_birth does not exist" })).toBe(true);
    expect(missingDatabaseChange({ code: "P0001", message: "Enter your full name" })).toBe(false);
  });
});

describe("must", () => {
  it("returns the row when the query succeeds", async () => {
    await expect(must(Promise.resolve({ data: [{ id: 1 }], error: null }))).resolves.toEqual({ data: [{ id: 1 }], error: null });
  });

  it("throws a friendly error instead of an empty result", async () => {
    await expect(must(Promise.resolve({ data: null, error: { code: "PGRST200", message: "Could not find a relationship" } }))).rejects.toThrow("Something went wrong, please try again");
  });
});
