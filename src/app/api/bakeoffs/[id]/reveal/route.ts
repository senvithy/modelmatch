import { NextResponse } from "next/server";
import { publicView, reveal } from "@/lib/engine/bakeoff";
import { api, getRegistry, state, visitorId } from "@/lib/server";

export const runtime = "nodejs";

export const POST = api(async (_req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const { id } = await params;
  const b = await state.bakeoffs.get(id);
  if (!b) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (b.ownerKey !== (await visitorId())) return NextResponse.json({ error: "Only the person who ran this bake-off can reveal it." }, { status: 403 });
  const updated = reveal(b);
  await state.bakeoffs.save(updated);
  return NextResponse.json(publicView(updated, await getRegistry()));
});
