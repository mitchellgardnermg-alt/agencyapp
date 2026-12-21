import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return path.endsWith(".ts") || path.endsWith(".tsx") ? [path] : [];
  });
}

const detail = readFileSync("app/agency/bookings/[id]/page.tsx", "utf8");

describe("booking detail worker embed", () => {
  it("names the assigned-worker foreign key and surfaces a query error", () => {
    expect(detail).toContain("workers!shift_positions_assigned_worker_id_fkey(display_name, profiles(avatar_path))");
    const thrown = detail.indexOf("if (bookingError) throw new Error(bookingError.message)");
    const missing = detail.indexOf("if (!booking) notFound()");
    expect(thrown).toBeGreaterThan(-1);
    expect(missing).toBeGreaterThan(thrown);
  });

  it("does not embed workers through shift_positions without a foreign key", () => {
    const ambiguous = /shift_positions\([^)]*workers\(/;
    const hits = sourceFiles("app").filter((path) => ambiguous.test(readFileSync(path, "utf8")));
    expect(hits).toEqual([]);
  });
});
