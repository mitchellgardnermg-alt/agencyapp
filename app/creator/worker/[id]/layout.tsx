import { notFound } from "next/navigation";
import { PortalShell } from "@/components/portal-shell";
import { openWorkerFrame } from "@/lib/platform/preview";

export const dynamic = "force-dynamic";

export default async function WorkerPreviewLayout({ children, params }: { children: React.ReactNode; params: Promise<{ id: string }> }) {
  const { id } = await params;
  const frame = await openWorkerFrame(id);
  if (frame.status === "missing") notFound();
  if (frame.status === "blocked") return <p className="form-error creatorblock">{frame.message}</p>;
  return (
    <PortalShell
      portal="employee"
      linkRoot={`/creator/worker/${frame.worker.id}`}
      agencyName={frame.worker.agencyName}
      personName={frame.worker.name}
      roleLabel="Worker account"
      brandColor={frame.worker.brandColor ?? undefined}
      logoUrl={frame.worker.logoUrl}
      viewBanner={{ text: `Viewing as ${frame.worker.name}, read only.`, exitHref: "/creator" }}
    >
      {children}
    </PortalShell>
  );
}
