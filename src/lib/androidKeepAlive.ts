import { Capacitor, registerPlugin } from '@capacitor/core';

export interface AndroidKeepAliveStatus {
  running: boolean;
  enabled: boolean;
  batteryOptimizationIgnored: boolean;
}

interface CistekKeepAlivePluginInterface {
  startService(): Promise<{ ok: boolean; running?: boolean }>;
  stopService(): Promise<{ ok: boolean; running?: boolean }>;
  getStatus(): Promise<AndroidKeepAliveStatus>;
  requestBatteryOptimizationExemption(): Promise<{ ok: boolean; ignored?: boolean }>;
}

const CistekKeepAlive = registerPlugin<CistekKeepAlivePluginInterface>('CistekKeepAlive');

export function isAndroidNativeApp(): boolean {
  try {
    return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
  } catch {
    return false;
  }
}

export async function startAndroidKeepAlive(): Promise<boolean> {
  if (!isAndroidNativeApp()) return false;
  try {
    const res = await CistekKeepAlive.startService();
    return Boolean(res?.ok);
  } catch {
    return false;
  }
}

export async function stopAndroidKeepAlive(): Promise<boolean> {
  if (!isAndroidNativeApp()) return false;
  try {
    const res = await CistekKeepAlive.stopService();
    return Boolean(res?.ok);
  } catch {
    return false;
  }
}

export async function getAndroidKeepAliveStatus(): Promise<AndroidKeepAliveStatus | null> {
  if (!isAndroidNativeApp()) return null;
  try {
    return await CistekKeepAlive.getStatus();
  } catch {
    return null;
  }
}

export async function requestAndroidBatteryExemption(): Promise<boolean> {
  if (!isAndroidNativeApp()) return false;
  try {
    const res = await CistekKeepAlive.requestBatteryOptimizationExemption();
    return Boolean(res?.ignored || res?.ok);
  } catch {
    return false;
  }
}
