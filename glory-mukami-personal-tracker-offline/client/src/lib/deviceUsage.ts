/**
 * The Android screen-time plugin (android/.../DeviceUsagePlugin.java).
 * Only Android has it; everywhere else these report "not available" rather
 * than pretending.
 */
import { Capacitor, registerPlugin } from "@capacitor/core";
import type { UsageRead } from "./screenTime";

export type UsageStatus = {
  available: boolean;
  granted: boolean;
  manufacturer?: string;
  model?: string;
  sdk?: number;
};

type DeviceUsagePlugin = {
  status(): Promise<UsageStatus>;
  openSettings(): Promise<void>;
  query(options: { days: number }): Promise<UsageRead>;
};

const DeviceUsage = registerPlugin<DeviceUsagePlugin>("DeviceUsage");

export function screenTimeSupported(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === "android";
}

export async function usageStatus(): Promise<UsageStatus> {
  if (!screenTimeSupported()) return { available: false, granted: false };
  try {
    return await DeviceUsage.status();
  } catch {
    // An older install without the plugin.
    return { available: false, granted: false };
  }
}

export async function openUsageSettings(): Promise<void> {
  await DeviceUsage.openSettings();
}

/** Android keeps detailed usage for about a week to ten days. */
export async function readUsage(days = 10): Promise<UsageRead> {
  return DeviceUsage.query({ days });
}
