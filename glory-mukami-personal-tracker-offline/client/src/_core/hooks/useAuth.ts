import { startLogin } from "@/const";
import { clearSessionToken } from "@/lib/api";
import { trpc } from "@/lib/trpc";
import { TRPCClientError } from "@trpc/client";
import { useCallback, useEffect, useMemo } from "react";

type UseAuthOptions = {
  redirectOnUnauthenticated?: boolean;
  redirectPath?: string;
};

/**
 * The last account the server confirmed on this device. Used only while the
 * server cannot be reached, so a signed-in person who opens the app offline
 * still sees their own journal (and their edits queue under their account)
 * instead of an empty guest one. Cleared when the server says nobody is signed
 * in, and on sign-out.
 */
const LAST_USER_KEY = "glory-personal-tracker:last-confirmed-user";
const OTHER_BUILD_KEY = "tracker-user";

function readLastUser<T>(): T | null {
  try {
    // "tracker-user" is where another build of this app kept it.
    const raw = localStorage.getItem(LAST_USER_KEY) ?? localStorage.getItem(OTHER_BUILD_KEY);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function writeLastUser(user: unknown): void {
  try {
    localStorage.removeItem(OTHER_BUILD_KEY);
    if (user) localStorage.setItem(LAST_USER_KEY, JSON.stringify(user));
    else localStorage.removeItem(LAST_USER_KEY);
  } catch {
    // Private mode: offline sign-in just isn't remembered.
  }
}

/** True when the request never got an answer — offline or server down. */
function isUnreachable(error: unknown): boolean {
  return error instanceof TRPCClientError && !error.data;
}

export function useAuth(options?: UseAuthOptions) {
  // Login is started via startLogin() in the effect below, only when we actually
  // navigate — never during render. startLogin() mints a one-time nonce + writes
  // the state cookie, so calling it per render would overwrite the cookie and
  // desync it from an in-flight login's `state`.
  const { redirectOnUnauthenticated = false, redirectPath } = options ?? {};
  const utils = trpc.useUtils();

  const meQuery = trpc.auth.me.useQuery(undefined, {
    retry: false,
    refetchOnWindowFocus: false,
  });

  const logoutMutation = trpc.auth.logout.useMutation({
    onSuccess: () => {
      utils.auth.me.setData(undefined, null);
    },
  });

  const logout = useCallback(async () => {
    try {
      await logoutMutation.mutateAsync();
    } catch (error: unknown) {
      if (
        error instanceof TRPCClientError &&
        error.data?.code === "UNAUTHORIZED"
      ) {
        return;
      }
      throw error;
    } finally {
      // Clear the Preview auto-login token mirrored into sessionStorage, so
      // header-based sessions (Safari ITP / WebView) are logged out too. The
      // backend cookie is cleared by the logout mutation.
      try {
        sessionStorage.removeItem("manus-cookie");
      } catch {}
      clearSessionToken();
      writeLastUser(null);
      utils.auth.me.setData(undefined, null);
      await utils.auth.me.invalidate();
    }
  }, [logoutMutation, utils]);

  // A definite answer from the server (a user, or null for "nobody") is
  // remembered; an unanswered request leaves the remembered account alone.
  useEffect(() => {
    if (meQuery.data !== undefined) writeLastUser(meQuery.data);
  }, [meQuery.data]);

  const state = useMemo(() => {
    localStorage.setItem(
      "manus-runtime-user-info",
      JSON.stringify(meQuery.data)
    );
    const offlineUser =
      meQuery.data === undefined && isUnreachable(meQuery.error)
        ? readLastUser<NonNullable<typeof meQuery.data>>()
        : null;
    const user = meQuery.data ?? offlineUser ?? null;
    return {
      user,
      // Only the very first check counts as loading. React Query puts a query
      // that has never had data back into "pending" on every refetch, and
      // treating that as loading made the sign-in gate unmount the whole app,
      // whose remount refetched again — a blank screen whenever offline.
      loading:
        (meQuery.isLoading && meQuery.errorUpdatedAt === 0) ||
        logoutMutation.isPending,
      error: meQuery.error ?? logoutMutation.error ?? null,
      isAuthenticated: Boolean(user),
    };
  }, [
    meQuery.data,
    meQuery.error,
    meQuery.errorUpdatedAt,
    meQuery.isLoading,
    logoutMutation.error,
    logoutMutation.isPending,
  ]);

  useEffect(() => {
    if (!redirectOnUnauthenticated) return;
    if (state.loading) return;
    if (state.user) return;
    if (typeof window === "undefined") return;
    if (redirectPath && window.location.pathname === redirectPath) return;

    // Navigate at this moment only. startLogin() mints the nonce + cookie itself.
    if (redirectPath) {
      window.location.href = redirectPath;
    } else {
      startLogin();
    }
  }, [
    redirectOnUnauthenticated,
    redirectPath,
    state.loading,
    state.user,
  ]);

  return {
    ...state,
    refresh: () => meQuery.refetch(),
    logout,
  };
}
