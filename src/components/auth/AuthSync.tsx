"use client";

import { useEffect } from "react";
import { isAuthRetryableFetchError } from "@supabase/supabase-js";
import { useQueryClient } from "@tanstack/react-query";
import { createClient, isSupabaseConfigured } from "@/lib/supabase/client";
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  DEFAULT_USER_PREFERENCES,
  type NotificationPreferences,
  type UserPreferences,
  type UserProfile,
  useAppStore,
} from "@/lib/stores/app-store";

function toNotificationPreferences(
  value: unknown
): NotificationPreferences {
  const input =
    typeof value === "object" && value !== null
      ? (value as Partial<NotificationPreferences>)
      : {};

  return {
    priceAlerts:
      typeof input.priceAlerts === "boolean"
        ? input.priceAlerts
        : DEFAULT_NOTIFICATION_PREFERENCES.priceAlerts,
    predictionComplete:
      typeof input.predictionComplete === "boolean"
        ? input.predictionComplete
        : DEFAULT_NOTIFICATION_PREFERENCES.predictionComplete,
    newsSentiment:
      typeof input.newsSentiment === "boolean"
        ? input.newsSentiment
        : DEFAULT_NOTIFICATION_PREFERENCES.newsSentiment,
    weeklyReport:
      typeof input.weeklyReport === "boolean"
        ? input.weeklyReport
        : DEFAULT_NOTIFICATION_PREFERENCES.weeklyReport,
  };
}

function toUserPreferences(value: unknown): UserPreferences {
  const input =
    typeof value === "object" && value !== null
      ? (value as Record<string, unknown>)
      : {};
  const theme = input.theme === "light" ? "light" : "dark";
  const defaultMarket =
    input.defaultMarket === "BSE" ||
    input.defaultMarket === "NASDAQ" ||
    input.defaultMarket === "NYSE" ||
    input.defaultMarket === "NSE"
      ? input.defaultMarket
      : DEFAULT_USER_PREFERENCES.defaultMarket;
  const newsFeed = Array.isArray(input.newsFeed)
    ? input.newsFeed.filter((entry): entry is string => typeof entry === "string")
    : DEFAULT_USER_PREFERENCES.newsFeed;
  const defaultModel =
    typeof input.defaultModel === "string" && input.defaultModel.length > 0
      ? input.defaultModel
      : DEFAULT_USER_PREFERENCES.defaultModel;

  return {
    theme,
    defaultMarket,
    newsFeed,
    defaultModel,
    notifications: toNotificationPreferences(input.notifications),
  };
}

/** Null means signed out. Throws when the account or its stored row could not be read. */
async function fetchUserProfile(): Promise<UserProfile | null> {
  const supabase = createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (isAuthRetryableFetchError(authError)) throw authError;
  if (!user) {
    return null;
  }

  let profile;
  try {
    const { data, error } = await supabase
      .from("users")
      .select("id, username, full_name, email, role, avatar_url, preferences")
      .eq("id", user.id)
      .maybeSingle();
    if (error) throw error;
    profile = data;
  } catch (error) {
    // A failed refresh does not invalidate what this same account already loaded.
    const loaded = useAppStore.getState().user;
    if (loaded?.id === user.id) return loaded;
    throw error;
  }

  // Only an account with no stored row falls back to its sign-up details.
  const preferences = toUserPreferences(profile?.preferences ?? user.user_metadata);

  return {
    id: user.id,
    username:
      (profile?.username as string | undefined) ||
      String(user.user_metadata.username || user.email?.split("@")[0] || "user"),
    full_name:
      (profile?.full_name as string | undefined) ||
      String(user.user_metadata.full_name || ""),
    email: (profile?.email as string | undefined) || user.email || "",
    role: profile?.role === "admin" ? "admin" : "user",
    avatar_url: (profile?.avatar_url as string | null | undefined) ?? null,
    preferences,
  };
}

export function AuthSync() {
  const queryClient = useQueryClient();
  const setTheme = useAppStore((state) => state.setTheme);
  const setUser = useAppStore((state) => state.setUser);

  useEffect(() => {
    if (!isSupabaseConfigured) return;
    const supabase = createClient();
    let generation = 0;
    let active = true;

    function clearAuthQueries() {
      queryClient.clear();
      // Existing observers need a new key after their cache entry is removed,
      // including same-null failures and account changes batched by React.
      useAppStore.getState().advanceAuthCacheEpoch();
    }

    function clearIdentity() {
      setUser(null);
      clearAuthQueries();
    }

    async function hydrateUser() {
      const requestGeneration = ++generation;
      let profile: UserProfile | null;
      try {
        profile = await fetchUserProfile();
      } catch {
        if (active && requestGeneration === generation) {
          clearIdentity();
          useAppStore.setState({ retryProfile: hydrateUser, profilePending: false });
        }
        return;
      }
      // An older profile request must never restore an account after logout
      // or overwrite a newer account's hydration.
      if (!active || requestGeneration !== generation) return;
      if (useAppStore.getState().user?.id !== profile?.id) clearAuthQueries();
      useAppStore.setState({ user: profile, retryProfile: null, profilePending: false });
      if (profile) {
        setTheme(profile.preferences.theme);
      }
    }

    void hydrateUser();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      if ((useAppStore.getState().user?.id ?? null) !== (session?.user?.id ?? null)) {
        clearIdentity();
        // A session here belongs to an account whose profile is not loaded yet.
        useAppStore.setState({ profilePending: Boolean(session) });
      }
      void hydrateUser();
    });

    return () => {
      active = false;
      generation++;
      subscription.unsubscribe();
    };
  }, [queryClient, setTheme, setUser]);

  return null;
}
