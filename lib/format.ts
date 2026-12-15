import { linePence } from "@/lib/domain/money";

export function formatPence(pence: number): string {
  return new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP" }).format(pence / 100);
}

export function formatPounds(pounds: number): string {
  return formatPence(Math.round(pounds * 100));
}

export function formatWhen(value: string | Date): string {
  return new Intl.DateTimeFormat("en-GB", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Europe/London",
  }).format(typeof value === "string" ? new Date(value) : value);
}

export function formatMinutes(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours}h ${rest}m` : `${hours}h`;
}

export function labelStatus(status: string): string {
  return status.split("_").map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join(" ");
}

export function payForMinutes(minutes: number, hourlyPounds: number): string {
  return formatPence(linePence(minutes, hourlyPounds));
}
