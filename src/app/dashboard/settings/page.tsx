"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { motion } from "framer-motion";
import {
  User,
  Bell,
  Globe,
  Palette,
  Shield,
  Key,
  Moon,
  Sun,
  Save,
  LogOut,
  CheckCircle2,
  AlertCircle,
} from "lucide-react";
import { logAuditEvent } from "@/lib/client/audit";
import { fetchJson } from "@/lib/client/fetch-json";
import { createClient } from "@/lib/supabase/client";
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  type NotificationPreferences,
  type UserProfile,
  type UserPreferences,
  useAppStore,
} from "@/lib/stores/app-store";
import { cn } from "@/lib/utils";

// Only toggles with something behind them. "Prediction complete", "news
// sentiment" and a "weekly P&L email" were listed here too, but nothing sent
// any of them -- a switch that does nothing is worse than no switch.
const notificationItems: Array<{
  key: keyof NotificationPreferences;
  label: string;
  desc: string;
}> = [
  {
    key: "priceAlerts",
    label: "Price Alerts",
    desc: "In-app alert when a watchlist price level is touched (checked after each market close)",
  },
];

export default function SettingsPage() {
  const user = useAppStore((state) => state.user);

  if (!user) {
    return (
      <div className="mx-auto max-w-3xl">
        <div className="card p-6">
          <h1
            className="text-2xl font-bold"
            style={{ color: "var(--color-text-primary)" }}
          >
            Settings
          </h1>
          <p className="mt-2 text-sm" style={{ color: "var(--color-text-muted)" }}>
            Your session could not be loaded. Please sign in again to manage
            account settings.
          </p>
        </div>
      </div>
    );
  }

  // Keyed by user id: the form's state is initialised from the profile once
  // per user, instead of an effect copying the profile into state on every
  // change (which also overwrote unsaved edits whenever the store refreshed).
  return <SettingsForm key={user.id} user={user} />;
}

function SettingsForm({ user }: { user: UserProfile }) {
  const router = useRouter();
  const { setUser, setTheme: applyTheme } = useAppStore();
  const [theme, setTheme] = useState<"dark" | "light">(user.preferences.theme);
  const [fullName, setFullName] = useState(user.full_name ?? "");
  const [username, setUsername] = useState(user.username ?? "");
  const email = user.email ?? "";
  const [defaultMarket, setDefaultMarket] =
    useState<UserPreferences["defaultMarket"]>(user.preferences.defaultMarket);
  const [defaultModel, setDefaultModel] = useState(user.preferences.defaultModel);
  const [notifications, setNotifications] = useState<NotificationPreferences>(
    user.preferences.notifications ?? DEFAULT_NOTIFICATION_PREFERENCES
  );
  const [status, setStatus] = useState<{
    tone: "success" | "error";
    message: string;
  } | null>(null);
  const [saving, setSaving] = useState(false);

  async function handleSave() {
    setSaving(true);
    setStatus(null);

    try {
      const trimmedUsername = username.trim().toLowerCase();
      const trimmedFullName = fullName.trim();

      if (trimmedUsername.length < 3) {
        throw new Error("Username must be at least 3 characters.");
      }

      if (trimmedUsername !== user.username) {
        const { available } = await fetchJson<{ available: boolean }>(
          `/api/auth/username?username=${encodeURIComponent(trimmedUsername)}`
        );

        if (!available) {
          throw new Error("That username is already in use.");
        }
      }

      const nextPreferences = {
        ...user.preferences,
        theme,
        defaultMarket,
        defaultModel,
        notifications,
      };

      const supabase = createClient();
      const { data, error } = await supabase
        .from("users")
        .update({
          username: trimmedUsername,
          full_name: trimmedFullName,
          preferences: nextPreferences,
        })
        .eq("id", user.id)
        .select("id, username, full_name, email, role, avatar_url, preferences")
        .single();

      if (error) {
        throw error;
      }

      const updatedUser: UserProfile = {
        id: data.id,
        username: data.username,
        full_name: data.full_name ?? "",
        email: data.email ?? user.email,
        role: data.role === "admin" ? "admin" : "user",
        avatar_url: data.avatar_url ?? null,
        preferences: nextPreferences,
      };

      setUser(updatedUser);
      applyTheme(theme);

      await logAuditEvent({
        actionType: "SETTINGS_CHANGE",
        entityType: "settings",
        oldValues: {
          username: user.username,
          full_name: user.full_name,
          preferences: user.preferences,
        },
        newValues: {
          username: updatedUser.username,
          full_name: updatedUser.full_name,
          preferences: nextPreferences,
        },
      }).catch(() => undefined);

      setStatus({
        tone: "success",
        message: "Your settings were saved.",
      });
    } catch (error) {
      setStatus({
        tone: "error",
        message:
          error instanceof Error
            ? error.message
            : "Could not save your settings.",
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleLogout() {
    await logAuditEvent({
      actionType: "LOGOUT",
      entityType: "auth",
      newValues: {
        at: new Date().toISOString(),
      },
    }).catch(() => undefined);

    try {
      const { error } = await createClient().auth.signOut();
      if (error) throw error;
    } catch {
      setStatus({ tone: "error", message: "Could not sign out. Please try again." });
      return;
    }
    setUser(null);
    router.push("/login");
    router.refresh();
  }

  return (
    <div className="mx-auto max-w-3xl">
      <div className="mb-6">
        <h1
          className="text-2xl font-bold"
          style={{ color: "var(--color-text-primary)" }}
        >
          Settings
        </h1>
        <p className="mt-1 text-sm" style={{ color: "var(--color-text-muted)" }}>
          Manage your account preferences and platform configuration
        </p>
      </div>

      <div className="space-y-6">
        <div className="card p-6">
          <div className="mb-4 flex items-center gap-2">
            <User className="h-4 w-4" style={{ color: "var(--color-info)" }} />
            <h3
              className="text-sm font-semibold"
              style={{ color: "var(--color-text-primary)" }}
            >
              Profile
            </h3>
          </div>
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label
                  className="mb-1.5 block text-xs font-medium"
                  style={{ color: "var(--color-text-muted)" }}
                >
                  Username
                </label>
                <input
                  type="text"
                  value={username}
                  onChange={(event) =>
                    setUsername(
                      event.target.value.toLowerCase().replace(/[^a-z0-9_]/g, "")
                    )
                  }
                  className="w-full rounded-lg px-4 py-2.5 text-sm outline-none"
                  style={{
                    background: "var(--color-surface)",
                    border: "1px solid var(--color-border)",
                    color: "var(--color-text-primary)",
                  }}
                />
              </div>
              <div>
                <label
                  className="mb-1.5 block text-xs font-medium"
                  style={{ color: "var(--color-text-muted)" }}
                >
                  Email
                </label>
                <input
                  type="email"
                  value={email}
                  readOnly
                  className="w-full rounded-lg px-4 py-2.5 text-sm outline-none opacity-70"
                  style={{
                    background: "var(--color-surface)",
                    border: "1px solid var(--color-border)",
                    color: "var(--color-text-primary)",
                  }}
                />
              </div>
            </div>
            <div>
              <label
                className="mb-1.5 block text-xs font-medium"
                style={{ color: "var(--color-text-muted)" }}
              >
                Display Name
              </label>
              <input
                type="text"
                value={fullName}
                onChange={(event) => setFullName(event.target.value)}
                className="w-full rounded-lg px-4 py-2.5 text-sm outline-none"
                style={{
                  background: "var(--color-surface)",
                  border: "1px solid var(--color-border)",
                  color: "var(--color-text-primary)",
                }}
              />
            </div>
          </div>
        </div>

        <div className="card p-6">
          <div className="mb-4 flex items-center gap-2">
            <Palette className="h-4 w-4" style={{ color: "var(--color-warning)" }} />
            <h3
              className="text-sm font-semibold"
              style={{ color: "var(--color-text-primary)" }}
            >
              Appearance
            </h3>
          </div>
          <div className="flex gap-3">
            {(["dark", "light"] as const).map((option) => {
              const icons = { dark: Moon, light: Sun };
              const Icon = icons[option];
              return (
                <button
                  key={option}
                  onClick={() => setTheme(option)}
                  className={cn(
                    "flex flex-1 items-center justify-center gap-2 rounded-lg py-3 text-sm font-medium capitalize transition-all"
                  )}
                  style={{
                    background:
                      theme === option
                        ? "var(--color-surface-offset)"
                        : "var(--color-surface)",
                    border: `1px solid ${
                      theme === option ? "var(--color-info)" : "var(--color-border)"
                    }`,
                    color:
                      theme === option
                        ? "var(--color-text-primary)"
                        : "var(--color-text-faint)",
                  }}
                >
                  <Icon className="h-4 w-4" /> {option}
                </button>
              );
            })}
          </div>
        </div>

        <div className="card p-6">
          <div className="mb-4 flex items-center gap-2">
            <Globe className="h-4 w-4" style={{ color: "var(--color-teal)" }} />
            <h3
              className="text-sm font-semibold"
              style={{ color: "var(--color-text-primary)" }}
            >
              Trading Preferences
            </h3>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label
                className="mb-1.5 block text-xs font-medium"
                style={{ color: "var(--color-text-muted)" }}
              >
                Default Market
              </label>
              <select
                value={defaultMarket}
                onChange={(event) =>
                  setDefaultMarket(
                    event.target.value as UserPreferences["defaultMarket"]
                  )
                }
                className="w-full rounded-lg px-4 py-2.5 text-sm outline-none"
                style={{
                  background: "var(--color-surface)",
                  border: "1px solid var(--color-border)",
                  color: "var(--color-text-primary)",
                }}
              >
                <option value="NSE">NSE (India)</option>
                <option value="BSE">BSE (India)</option>
                <option value="NASDAQ">NASDAQ (US)</option>
                <option value="NYSE">NYSE (US)</option>
              </select>
            </div>
            <div>
              <label
                className="mb-1.5 block text-xs font-medium"
                style={{ color: "var(--color-text-muted)" }}
              >
                Default ML Model
              </label>
              <select
                value={defaultModel}
                onChange={(event) => setDefaultModel(event.target.value)}
                className="w-full rounded-lg px-4 py-2.5 text-sm outline-none"
                style={{
                  background: "var(--color-surface)",
                  border: "1px solid var(--color-border)",
                  color: "var(--color-text-primary)",
                }}
              >
                <option value="ENSEMBLE">Ensemble (Auto)</option>
                <option value="LSTM">Sequence model (gradient-boosted)</option>
                <option value="RANDOM_FOREST">Random Forest</option>
                <option value="GAN">Scenario model (gradient-boosted)</option>
                <option value="TECHNICAL">Technical Analysis</option>
                <option value="PVD_MOMENTUM">PVD Momentum</option>
              </select>
            </div>
          </div>
        </div>

        <div className="card p-6">
          <div className="mb-4 flex items-center gap-2">
            <Bell className="h-4 w-4" style={{ color: "var(--color-info)" }} />
            <h3
              className="text-sm font-semibold"
              style={{ color: "var(--color-text-primary)" }}
            >
              Notifications
            </h3>
          </div>
          <div className="space-y-3">
            {notificationItems.map((notification) => (
              <div
                key={notification.key}
                className="flex items-center justify-between rounded-lg px-4 py-3"
                style={{ background: "var(--color-surface)" }}
              >
                <div>
                  <p
                    className="text-sm font-medium"
                    style={{ color: "var(--color-text-primary)" }}
                  >
                    {notification.label}
                  </p>
                  <p
                    className="text-[11px]"
                    style={{ color: "var(--color-text-faint)" }}
                  >
                    {notification.desc}
                  </p>
                </div>
                <button
                  role="switch"
                  aria-checked={notifications[notification.key]}
                  aria-label={notification.label}
                  onClick={() =>
                    setNotifications((current) => ({
                      ...current,
                      [notification.key]: !current[notification.key],
                    }))
                  }
                  className="relative h-5 w-9 shrink-0 rounded-full transition-colors"
                  style={{
                    background: notifications[notification.key]
                      ? "#2ECC71"
                      : "var(--color-surface-offset)",
                  }}
                >
                  <span
                    className="absolute left-0.5 top-0.5 h-4 w-4 rounded-full bg-white transition-transform"
                    style={{
                      transform: notifications[notification.key]
                        ? "translateX(16px)"
                        : "translateX(0)",
                    }}
                  />
                </button>
              </div>
            ))}
          </div>
        </div>

        <div className="card p-6">
          <div className="mb-4 flex items-center gap-2">
            <Shield className="h-4 w-4" style={{ color: "#E74C3C" }} />
            <h3
              className="text-sm font-semibold"
              style={{ color: "var(--color-text-primary)" }}
            >
              Security
            </h3>
          </div>
          <div className="space-y-3">
            <div
              className="flex w-full items-center justify-between rounded-lg px-4 py-3"
              style={{ background: "var(--color-surface)" }}
            >
              <div className="flex items-center gap-3">
                <Key className="h-4 w-4" style={{ color: "var(--color-text-muted)" }} />
                <span
                  className="text-sm"
                  style={{ color: "var(--color-text-primary)" }}
                >
                  Password changes
                </span>
              </div>
              <span className="text-xs" style={{ color: "var(--color-text-faint)" }}>
                Managed through Supabase Auth
              </span>
            </div>
            <button
              onClick={handleLogout}
              className="flex w-full items-center justify-between rounded-lg px-4 py-3 text-left transition-colors hover:bg-white/[0.03]"
              style={{ background: "var(--color-surface)" }}
            >
              <div className="flex items-center gap-3">
                <LogOut className="h-4 w-4" style={{ color: "#E74C3C" }} />
                <span className="text-sm" style={{ color: "#E74C3C" }}>
                  Sign Out
                </span>
              </div>
            </button>
          </div>
        </div>

        {status && (
          <motion.div
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            className="flex items-center gap-2 rounded-lg px-4 py-3 text-sm"
            style={{
              background:
                status.tone === "success"
                  ? "rgba(46, 204, 113, 0.12)"
                  : "rgba(231, 76, 60, 0.12)",
              border:
                status.tone === "success"
                  ? "1px solid rgba(46, 204, 113, 0.2)"
                  : "1px solid rgba(231, 76, 60, 0.2)",
              color: status.tone === "success" ? "#2ECC71" : "#E74C3C",
            }}
          >
            {status.tone === "success" ? (
              <CheckCircle2 className="h-4 w-4 shrink-0" />
            ) : (
              <AlertCircle className="h-4 w-4 shrink-0" />
            )}
            {status.message}
          </motion.div>
        )}

        <div className="flex justify-end">
          <button
            onClick={handleSave}
            disabled={saving}
            className="flex items-center gap-2 rounded-lg px-6 py-2.5 text-sm font-semibold text-white transition-all hover:brightness-110"
            style={{
              background: "linear-gradient(135deg, #3498DB, #2980B9)",
              opacity: saving ? 0.7 : 1,
            }}
          >
            <Save className="h-4 w-4" />
            {saving ? "Saving..." : "Save Changes"}
          </button>
        </div>
      </div>
    </div>
  );
}
