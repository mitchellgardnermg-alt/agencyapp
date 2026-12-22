"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Clock3 } from "lucide-react";
import { formatWhen } from "@/lib/format";
import { createClient } from "@/lib/supabase/client";

export type ClockShift = {
  positionId: number;
  client: string;
  venue: string;
  roleName: string;
  startsAt: string;
  endsAt: string;
  uniform?: string | null;
  payRate: number;
  attendanceStatus: string;
  address?: { line1?: string } | null;
};

export function ClockPanel({ shift, requirePhoto = false, agencyId = 0, timeZone = "Europe/London" }: { shift: ClockShift | null; requirePhoto?: boolean; agencyId?: number; timeZone?: string }) {
  const router = useRouter();
  const photo = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const [failed, setFailed] = useState(false);
  const clocked = shift?.attendanceStatus === "clocked_in";

  async function clock() {
    if (!shift) return;
    setPending(true);
    setMessage("");
    setFailed(false);
    let latitude: number | undefined;
    let longitude: number | undefined;
    let locationConsent = false;
    if (typeof navigator !== "undefined" && navigator.geolocation) {
      try {
        const position = await new Promise<GeolocationPosition>((resolve, reject) => {
          navigator.geolocation.getCurrentPosition(resolve, reject, { enableHighAccuracy: true, timeout: 8000, maximumAge: 0 });
        });
        latitude = position.coords.latitude;
        longitude = position.coords.longitude;
        locationConsent = true;
      } catch {
        locationConsent = false;
      }
    }
    let photoPath: string | undefined;
    const file = photo.current?.files?.[0];
    if (!clocked && requirePhoto) {
      if (!file) {
        setPending(false);
        setFailed(true);
        setMessage("A clock-in photo is required");
        return;
      }
      try {
        photoPath = await uploadClockPhoto(agencyId, shift.positionId, file);
      } catch (error) {
        setPending(false);
        setFailed(true);
        setMessage(error instanceof Error ? error.message : "The photo could not be uploaded");
        return;
      }
    }
    const response = await fetch("/api/shifts", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        action: clocked ? "clock_out" : "clock_in",
        positionId: shift.positionId,
        latitude,
        longitude,
        locationConsent,
        photoPath,
      }),
    });
    const body = (await response.json().catch(() => ({}))) as { error?: string };
    setPending(false);
    if (!response.ok) {
      setFailed(true);
      setMessage(body.error || "Clock action failed");
      return;
    }
    if (clocked) {
      router.replace(`/employee/dashboard?notice=${encodeURIComponent("Clock-out saved. The timesheet is with the client.")}`);
      return;
    }
    setMessage("Clock-in saved.");
    router.refresh();
  }

  if (!shift) {
    return (
      <div className="card">
        <h3>No shift to clock</h3>
        <p>When the agency assigns you, the shift appears here with its venue and pay.</p>
      </div>
    );
  }

  return (
    <div className="card">
      <h3>{shift.client}</h3>
      <p>{shift.roleName} · {shift.venue}</p>
      <div className="facts">
        <span>{formatWhen(shift.startsAt, timeZone)} – {formatWhen(shift.endsAt, timeZone)}</span>
        <span>{shift.address?.line1 || "Address on the booking"}</span>
        <span>{shift.uniform || "Follow the venue instructions"}</span>
        <span>£{Number(shift.payRate).toFixed(2)} per hour</span>
        <span>Clock-in uses your location and must be within 200 metres of the venue pin.</span>
      </div>
      {!clocked && requirePhoto && (
        <label>Clock-in photo
          <input ref={photo} name="photo" type="file" accept="image/jpeg,image/png,image/webp" required />
        </label>
      )}
      <button className={clocked ? "clock out" : "clock"} type="button" disabled={pending} onClick={clock}>
        <Clock3 />{pending ? "Saving…" : clocked ? "Clock out" : "Clock in"}
      </button>
      {message && <p className={failed ? "form-error" : "form-notice"}>{message}</p>}
    </div>
  );
}

async function uploadClockPhoto(agencyId: number, positionId: number, file: File) {
  const extension = file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : file.type === "image/jpeg" ? "jpg" : "";
  if (!extension) throw new Error("Use a JPEG, PNG or WebP photo");
  if (file.size > 5 * 1024 * 1024) throw new Error("Photo must be 5 MB or smaller");
  const path = `${agencyId}/${positionId}/${crypto.randomUUID()}.${extension}`;
  const { error } = await createClient().storage.from("clock-photos").upload(path, file, { contentType: file.type, upsert: false });
  if (error) throw new Error(error.message);
  return path;
}
