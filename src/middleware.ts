import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

const PROTECTED_PREFIXES = ["/dashboard", "/chat", "/models", "/compare", "/settings", "/projects"];
const AUTH_PAGES = ["/login", "/register", "/forgot-password", "/verify-email"];
const LOCAL_SESSION_COOKIE = "nexus_session";

export function isSupabaseConfigured() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  return Boolean(url && key && !url.includes("your-project") && !key.includes("your-anon-key"));
}

export async function middleware(request: NextRequest) {
  const path = request.nextUrl.pathname;
  const isProtected = PROTECTED_PREFIXES.some((p) => path === p || path.startsWith(p + "/"));
  const isAuthPage = AUTH_PAGES.includes(path);

  // Local mode (no Supabase env): the built-in local backend handles auth.
  // Middleware only checks for a session cookie; the session is verified
  // server-side by the layout and API routes.
  if (!isSupabaseConfigured()) {
    const hasLocalSession = Boolean(request.cookies.get(LOCAL_SESSION_COOKIE)?.value);
    if (isProtected && !hasLocalSession) {
      const url = request.nextUrl.clone();
      url.pathname = "/login";
      url.searchParams.set("next", path);
      return NextResponse.redirect(url);
    }
    // Do NOT bounce /login back to /dashboard based only on cookie presence:
    // a stale or expired session cookie would create an infinite redirect loop
    // (/dashboard -> AppLayout sees no user -> /login -> middleware -> /dashboard).
    // Protected layouts verify the session server-side, and the login page
    // verifies it client-side and redirects when it's actually valid.
    return NextResponse.next({ request: { headers: request.headers } });
  }

  let response = NextResponse.next({ request: { headers: request.headers } });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet: { name: string; value: string; options: CookieOptions }[]) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options)
          );
        }
      }
    }
  );

  const { data: { user } } = await supabase.auth.getUser();

  if (isProtected && !user) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = "";
    url.searchParams.set("next", path);
    return NextResponse.redirect(url);
  }

  const desktopHandoff =
    path === "/login" && request.nextUrl.searchParams.get("desktop") === "1";
  if (isAuthPage && user && !desktopHandoff) {
    const url = request.nextUrl.clone();
    url.search = "";
    url.pathname = "/dashboard";
    return NextResponse.redirect(url);
  }

  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)"]
};
