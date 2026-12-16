import { notFound } from "next/navigation";
import { PortalShell } from "@/components/portal-shell";
import { openClientFrame } from "@/lib/platform/preview";

export const dynamic = "force-dynamic";

export default async function ClientPreviewLayout({ children, params }: { children: React.ReactNode; params: Promise<{ id: string }> }) {
  const { id } = await params;
  const frame = await openClientFrame(id);
  if (frame.status === "missing") notFound();
  if (frame.status === "blocked") return <p className="form-error creatorblock">{frame.message}</p>;
  return (
    <PortalShell
      portal="client"
      linkRoot={`/creator/client/${frame.client.id}`}
      agencyName={frame.client.agencyName}
      personName={frame.client.name}
      roleLabel="Client account"
      brandColor={frame.client.brandColor ?? undefined}
      logoUrl={frame.client.logoUrl}
      viewBanner={{ text: `Viewing as ${frame.client.name}, read only.`, exitHref: "/creator" }}
    >
      {children}
    </PortalShell>
  );
}
