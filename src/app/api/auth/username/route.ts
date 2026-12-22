import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { rateLimit, tooManyRequests } from "@/lib/server/rate-limit";
import { loginRequestSchema } from "@/lib/server/validation";

type ResponseCookie = {
  name: string;
  value: string;
  options?: Record<string, unknown>;
};

function normalizeUsername(input: string | null) {
  return input?.trim().toLowerCase() ?? "";
}

export async function GET(request: NextRequest) {
  try {
    // Unauthenticated endpoint that echoes whether a username exists --
    // throttle it so it can't be used to enumerate registered usernames
    // at unlimited rate (the POST login below already throttles similarly).
    const limit = await rateLimit("username-check", request, 20, 60);
    if (!limit.ok) {
      return tooManyRequests(60);
    }

    const username = normalizeUsername(
      new URL(request.url).searchParams.get("username")
    );

    if (username.length < 3) {
      return NextResponse.json(
        { error: "username must be at least 3 characters" },
        { status: 400 }
      );
    }

    // Service role: row-level security hides other users' rows from a signed-in
    // caller, which made every taken name look available.
    const { data, error } = await createAdminClient()
      .from("users")
      .select("id")
      .eq("username", username)
      .maybeSingle();

    if (error) {
      throw error;
    }

    return NextResponse.json({ available: data === null });
  } catch (error) {
    console.error("Username availability error:", error);
    return NextResponse.json(
      { error: "Failed to check username availability" },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    // Credential-checking endpoint: throttle to blunt password brute-forcing.
    const limit = await rateLimit("login", request, 10, 60);
    if (!limit.ok) {
      return tooManyRequests(60);
    }

    const body = loginRequestSchema.safeParse(await request.json().catch(() => null));

    if (!body.success) {
      return NextResponse.json(
        { error: "username and password are required" },
        { status: 400 }
      );
    }

    const { username, password } = body.data;
    const admin = createAdminClient();
    const { data: profile, error: profileError } = await admin
      .from("users")
      .select("id, email")
      .eq("username", username)
      .maybeSingle();

    if (profileError) {
      throw profileError;
    }

    if (!profile?.email) {
      return NextResponse.json(
        { error: "Invalid username or password" },
        { status: 401 }
      );
    }

    const responseCookies: ResponseCookie[] = [];
    const supabase = createServerClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      {
        cookies: {
          getAll() {
            return request.cookies.getAll();
          },
          setAll(cookiesToSet: ResponseCookie[]) {
            cookiesToSet.forEach(({ name, value, options }) => {
              responseCookies.push({ name, value, options });
            });
          },
        },
      }
    );

    const { error: authError } = await supabase.auth.signInWithPassword({
      email: profile.email,
      password,
    });

    if (authError) {
      // The 429 and 503 below happen only for a username that exists. GET already
      // answers that question publicly, so they reveal nothing new.
      if (authError.status === 429) {
        return NextResponse.json(
          { error: "Too many sign-in attempts. Wait a minute, then try again." },
          { status: 429, headers: { "Retry-After": "60" } }
        );
      }
      // Supabase Auth checks the password before this, so only the account's
      // owner sees it.
      if (authError.code === "email_not_confirmed") {
        return NextResponse.json(
          { error: "Confirm your email address first, using the link we sent when you signed up." },
          { status: 403 }
        );
      }
      // Every other 400 looks like a wrong password. A banned account is refused
      // before the password check, so naming it would reveal the username exists.
      if (authError.status === 400) {
        return NextResponse.json(
          { error: "Invalid username or password" },
          { status: 401 }
        );
      }
      console.error("Username login: auth service failed", {
        status: authError.status, code: authError.code,
      });
      return NextResponse.json(
        { error: "Sign-in is temporarily unavailable. Try again in a few minutes." },
        { status: 503 }
      );
    }

    await admin.from("audit_log").insert({
      user_id: profile.id,
      action_type: "LOGIN",
      entity_type: "auth",
      new_values: {
        username,
      },
      ip_address:
        request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null,
      user_agent: request.headers.get("user-agent"),
    });

    const response = NextResponse.json({ ok: true });
    responseCookies.forEach(({ name, value, options }) => {
      response.cookies.set(name, value, options);
    });
    return response;
  } catch (error) {
    console.error("Username login error:", error);
    return NextResponse.json(
      { error: "Failed to sign in" },
      { status: 500 }
    );
  }
}
