import { type NextRequest } from "next/server";
import { CSP_HEADER, contentSecurityPolicy } from "@/lib/csp";
import { updateSession } from "@/lib/supabase/middleware";

export async function middleware(request: NextRequest) {
  const policy = contentSecurityPolicy(crypto.randomUUID());
  // Next reads the one-time code from the request's header, the browser from the response's
  request.headers.set(CSP_HEADER, policy);
  const response = await updateSession(request);
  response.headers.set(CSP_HEADER, policy);
  return response;
}

export const config = {
  matcher: [
    /*
     * Match all request paths except:
     * - _next/static (static files)
     * - _next/image (image optimization)
     * - favicon.ico (favicon)
     * - manifest.webmanifest (browsers ask for it without cookies)
     * - public folder assets
     */
    "/((?!_next/static|_next/image|favicon.ico|manifest.webmanifest$|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
