import { NextResponse } from "next/server";
import { z } from "zod";
import { publicView, recordVote, VoteError } from "@/lib/engine/bakeoff";
import { api, getRegistry, state, visitorId } from "@/lib/server";

export const runtime = "nodejs";

const body = z.object({ taskId: z.string().regex(/^t\d+$/), label: z.string().regex(/^[A-D]$/) });

export const POST = api(async (req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const { id } = await params;
  const b = await state.bakeoffs.get(id);
  if (!b) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (b.ownerKey !== (await visitorId())) return NextResponse.json({ error: "Only the person who ran this bake-off can vote." }, { status: 403 });

  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid vote" }, { status: 400 });
  try {
    const updated = recordVote(b, parsed.data);
    await state.bakeoffs.save(updated);
    return NextResponse.json(publicView(updated, await getRegistry()));
  } catch (err) {
    if (err instanceof VoteError) return NextResponse.json({ error: err.message }, { status: 409 });
    throw err;
  }
});
