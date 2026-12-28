import { NextRequest, NextResponse } from "next/server";
import { createWorker } from "tesseract.js";
export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export async function POST(req: NextRequest) {
  const t = Date.now();
  let info = "";
  try {
    const body = await req.json();
    const m = String(body.dataUrl ?? "").match(/^data:image\/[a-zA-Z0-9.+-]+;base64,([\s\S]+)$/);
    const buf = Buffer.from(m ? m[1] : "", "base64");
    info += `bytes=${buf.length} `;
    const worker = await createWorker("eng");
    info += `worker=${Date.now() - t}ms `;
    const { data } = await worker.recognize(buf);
    return NextResponse.json({ ok: true, text: data.text.slice(0, 200), info, ms: Date.now() - t });
  } catch (e) {
    return NextResponse.json({ ok: false, info, err: e instanceof Error ? `${e.message}\n${e.stack}` : String(e), ms: Date.now() - t });
  }
}
