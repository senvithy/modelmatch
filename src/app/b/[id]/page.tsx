import { notFound } from "next/navigation";
import { BakeoffView } from "@/components/BakeoffView";
import { MockBanner, SiteHeader } from "@/components/Chrome";
import { publicView } from "@/lib/engine/bakeoff";
import { isMockMode } from "@/lib/engine/mock";
import { getRegistry, requireStorage, state } from "@/lib/server";
import { cookies } from "next/headers";

export const dynamic = "force-dynamic";

export default async function BakeoffPage({ params }: { params: Promise<{ id: string }> }) {
  requireStorage();
  const { id } = await params;
  const b = await state.bakeoffs.get(id);
  if (!b) notFound();
  // Read-only cookie check here; the API routes enforce ownership for writes.
  const isOwner = (await cookies()).get("mm_uid")?.value === b.ownerKey;
  return (
    <>
      {isMockMode() && <MockBanner />}
      <SiteHeader />
      <main className="px-4 pb-24 sm:px-6">
        <BakeoffView initial={publicView(b, await getRegistry())} isOwner={isOwner} />
      </main>
    </>
  );
}
