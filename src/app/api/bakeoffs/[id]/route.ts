import { NextResponse } from "next/server";
import { publicView } from "@/lib/engine/bakeoff";
import { api, getRegistry, state, visitorId } from "@/lib/server";

export const runtime = "nodejs";

/** Anyone with the link can view (ids are unguessable), so results are shareable. */
export const GET = api(async (_req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const { id } = await params;
  const b = await state.bakeoffs.get(id);
  if (!b) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const isOwner = b.ownerKey === (await visitorId());
  return NextResponse.json({ ...publicView(b, await getRegistry()), isOwner });
});
