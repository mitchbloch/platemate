import { NextRequest, NextResponse } from "next/server";
import { describeCspReport } from "@/lib/csp";

const MAX_REPORT_BYTES = 10_000;

/** POST — browsers report what the Content-Security-Policy blocks, signed in
 *  or not. Logged only (docs/RUNBOOK.md). */
export async function POST(request: NextRequest) {
  if (Number(request.headers.get("content-length") ?? Infinity) <= MAX_REPORT_BYTES) {
    const line = describeCspReport(await request.json().catch(() => null));
    if (line) console.warn(`[csp] ${line}`);
  }
  return new NextResponse(null, { status: 204 });
}
