import { createServerClient } from "@supabase/ssr";
import type { CookieOptions } from "@supabase/ssr";
import { cookies } from "next/headers";
import { appOrigin } from "@/lib/app-origin";
import { env } from "@/lib/env";

type CookieToSet = {
  name: string;
  value: string;
  options?: CookieOptions;
};

const recoveryCookieName = "brieflock-password-recovery";
const recoveryCookiePath = "/reset-password";

function isRecoverySessionCookie(name: string) {
  return name === recoveryCookieName || name.startsWith(`${recoveryCookieName}.`);
}

export async function createServerSupabaseClient(purpose?: "password-recovery") {
  const cookieStore = await cookies();
  const recovery = purpose === "password-recovery";

  return createServerClient(
    env().NEXT_PUBLIC_SUPABASE_URL,
    env().NEXT_PUBLIC_SUPABASE_ANON_KEY,
    {
      cookieOptions: recovery ? {
        name: recoveryCookieName,
        path: recoveryCookiePath,
        httpOnly: true,
        sameSite: "lax",
        secure: new URL(appOrigin()).protocol === "https:",
      } : undefined,
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet: CookieToSet[]) {
          try {
            cookiesToSet.forEach(({ name, value, options }) => {
              cookieStore.set(name, value, recovery && options?.maxAge ? {
                ...options,
                maxAge: isRecoverySessionCookie(name) ? 900 : 3600,
              } : options);
            });
          } catch {
            // Server Components cannot set cookies; middleware refreshes them.
          }
        },
      },
    },
  );
}

export async function clearPasswordRecoverySession() {
  const cookieStore = await cookies();
  for (const { name } of cookieStore.getAll()) {
    if (isRecoverySessionCookie(name)) {
      cookieStore.set(name, "", { path: recoveryCookiePath, maxAge: 0 });
    }
  }
}
