import React, { useEffect, useRef, useState } from 'react';
import {
  Bell,
  BookOpen,
  Cloud,
  CloudDownload,
  CloudUpload,
  Download,
  HardDrive,
  KeyRound,
  Server,
  Upload,
  Volume2,
  X,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { ServerQrPairing } from './ServerQrPairing';
import { TUTORIAL_SECTIONS } from './TutorialOverlay';
import {
  downloadPortableBackupFile,
  getLatestCloudBackupMeta,
  getSignedInGoogleEmail,
  restoreCompanyBackupFromCloud,
  restorePortableBackupFile,
  uploadCompanyBackupToCloud,
  type CloudBackupMeta,
} from '../lib/cloudBackup';
import { syncCompanyToCloud } from '../lib/cloudMirror';
import { hasConfiguredFirestore } from '../lib/firebase';
import { googleSignIn } from '../lib/googleAuth';
import type { DesktopSettings } from '../lib/notifications';
import {
  getCustomServerBaseUrl,
  getEffectiveServerOrigin,
  getSharedTailscaleUrl,
  getTunnelHeaders,
  isElectronApp,
  isTailscaleHost,
  normalizeBaseUrl,
  setCustomServerBaseUrl,
  setSharedTailscaleUrl,
  testServerConnection,
} from '../lib/serverConnection';
import {
  DEFAULT_ALERT_SOUND_ID,
  DEFAULT_CALENDAR_SOUND_ID,
  DEFAULT_CHAT_SOUND_ID,
  DEFAULT_NOTIF_DURATION_SEC,
  SOUND_CATALOG,
  playCatalogSound,
  readAudioFileAsDataUrl,
} from '../lib/soundCatalog';
import {
  COLOR_THEMES,
  resolveEffectiveSeasonalTheme,
} from '../lib/themes';
import type {
  ColorThemeId,
  CustomSoundEntry,
  CustomThemePalette,
  GlobalUiConfig,
  PublicCompany,
  UserPreferences,
  UserRole,
} from '../types/erp';

const REMEMBER_COMPANY_KEY = 'cistek_remembered_company';

const DEFAULT_CUSTOM_THEME_DARK: CustomThemePalette = {
  enabled: false,
  accent: '#059669',
  bg: '#04120e',
  panel: '#08201a',
  card: '#0c2b22',
  radius: 'rounded',
};

interface PreferencesModalProps {
  open: boolean;
  prefs: UserPreferences;
  company?: PublicCompany;
  username?: string;
  role?: UserRole;
  globalUi?: GlobalUiConfig;
  onPreviewPrefs?: (prefs: UserPreferences) => void;
  onSave: (prefs: UserPreferences) => Promise<void>;
  onBackupRestored?: () => void;
  onOpenTutorial?: (sectionId?: string | null) => void;
  notify?: (title: string, msg: string) => void;
  onClose: () => void;
}

export const PreferencesModal: React.FC<PreferencesModalProps> = ({
  open,
  prefs,
  company,
  username,
  role,
  globalUi,
  onPreviewPrefs,
  onSave,
  onBackupRestored,
  onOpenTutorial,
  notify,
  onClose,
}) => {
  const [tutorialPick, setTutorialPick] = useState<string>('all');
  const [tema, setTema] = useState<'dark' | 'light'>(prefs.tema || 'dark');
  const [colorTheme, setColorTheme] = useState<ColorThemeId>(prefs.color_theme || 'corporativo');
  const [customTheme, setCustomTheme] = useState<CustomThemePalette>(
    prefs.custom_theme || DEFAULT_CUSTOM_THEME_DARK
  );
  const [useSeasonalColors, setUseSeasonalColors] = useState<boolean>(
    Boolean(prefs.usar_colores_festivos)
  );
  const [chatDocked, setChatDocked] = useState<boolean>(Boolean(prefs.chat_docked));
  const [chatStyle, setChatStyle] = useState<'clasico' | 'moderno' | 'burbujas' | 'compacto'>(
    prefs.chat_style || 'moderno'
  );
  const [rememberCompany, setRememberCompany] = useState<boolean>(false);
  const [layout, setLayout] = useState<'layout-left' | 'layout-right' | 'layout-bottom'>(
    prefs.layout || 'layout-left'
  );
  const [chatSize, setChatSize] = useState<number>(prefs.chat_size || 13);
  const [formatoHora, setFormatoHora] = useState<'12' | '24'>(prefs.formato_hora || '12');

  const activeSeasonal = resolveEffectiveSeasonalTheme(globalUi);
  const colorLockedByCreator = Boolean(globalUi?.forceGlobalColorTheme && globalUi.globalColorTheme);

  const [notifDuration, setNotifDuration] = useState<number>(
    prefs.notif_duration ?? DEFAULT_NOTIF_DURATION_SEC
  );
  const [alertSound, setAlertSound] = useState<string>(
    prefs.alert_sound || DEFAULT_ALERT_SOUND_ID
  );
  const [calendarSound, setCalendarSound] = useState<string>(
    prefs.calendar_sound || DEFAULT_CALENDAR_SOUND_ID
  );
  const [chatSound, setChatSound] = useState<string>(prefs.chat_sound || DEFAULT_CHAT_SOUND_ID);
  const [customSounds, setCustomSounds] = useState<Record<string, CustomSoundEntry>>(
    prefs.custom_sounds || {}
  );
  const [soundError, setSoundError] = useState('');

  // Multi-device real-time sync URL
  const [serverUrl, setServerUrl] = useState(
    () => getCustomServerBaseUrl() || getSharedTailscaleUrl(company?.id)
  );
  const [lanInfo, setLanInfo] = useState<string[]>([]);
  const [tailscaleInfo, setTailscaleInfo] = useState<string[]>([]);
  const [serverMsg, setServerMsg] = useState('');
  const [serverMsgOk, setServerMsgOk] = useState(true);
  const [testingServer, setTestingServer] = useState(false);
  const [mixedBlockedUrl, setMixedBlockedUrl] = useState('');

  const [saving, setSaving] = useState(false);

  // Self-service password change
  const [curPass, setCurPass] = useState('');
  const [newPass, setNewPass] = useState('');
  const [confirmPass, setConfirmPass] = useState('');
  const [passBusy, setPassBusy] = useState(false);
  const [passMsg, setPassMsg] = useState('');
  const [passMsgOk, setPassMsgOk] = useState(true);

  // Desktop server settings & Google/portable backup
  const isDesktop = isElectronApp();
  const canManageBackup = Boolean(company && (role === 'admin' || role === 'creador'));
  const [desktopSettings, setDesktopSettings] = useState<DesktopSettings>({
    minimizeToTray: true,
    autoStart: false,
    backupOnQuit: true,
  });
  const [googleEmail, setGoogleEmail] = useState<string | null>(null);
  const [backupMeta, setBackupMeta] = useState<CloudBackupMeta | null>(null);
  const [backupBusy, setBackupBusy] = useState<string | null>(null);
  const [backupMsg, setBackupMsg] = useState('');
  const [backupMsgOk, setBackupMsgOk] = useState(true);
  const [confirmCloudRestore, setConfirmCloudRestore] = useState(false);
  const [pendingJsonFile, setPendingJsonFile] = useState<File | null>(null);
  const jsonInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setTema(prefs.tema || 'dark');
    setColorTheme(prefs.color_theme || 'corporativo');
    setCustomTheme(prefs.custom_theme || DEFAULT_CUSTOM_THEME_DARK);
    setUseSeasonalColors(Boolean(prefs.usar_colores_festivos));
    setChatDocked(Boolean(prefs.chat_docked));
    setChatStyle(prefs.chat_style || 'moderno');
    try {
      const savedRaw = localStorage.getItem(REMEMBER_COMPANY_KEY);
      if (savedRaw && company) {
        const parsed = JSON.parse(savedRaw) as { id?: string };
        setRememberCompany(parsed?.id === company.id);
      } else {
        setRememberCompany(false);
      }
    } catch {
      setRememberCompany(false);
    }
    setLayout(prefs.layout || 'layout-left');
    setChatSize(prefs.chat_size || 13);
    setFormatoHora(prefs.formato_hora || '12');
    setNotifDuration(prefs.notif_duration ?? DEFAULT_NOTIF_DURATION_SEC);
    setAlertSound(prefs.alert_sound || DEFAULT_ALERT_SOUND_ID);
    setCalendarSound(prefs.calendar_sound || DEFAULT_CALENDAR_SOUND_ID);
    setChatSound(prefs.chat_sound || DEFAULT_CHAT_SOUND_ID);
    setCustomSounds(prefs.custom_sounds || {});
    setServerUrl(getCustomServerBaseUrl() || getSharedTailscaleUrl(company?.id));
    setSoundError('');
    setServerMsg('');
    setServerMsgOk(true);
    setMixedBlockedUrl('');
    setBackupMsg('');
    setBackupMsgOk(true);
    setConfirmCloudRestore(false);
    setPendingJsonFile(null);
    setCurPass('');
    setNewPass('');
    setConfirmPass('');
    setPassMsg('');
    setPassMsgOk(true);

    const origin = getEffectiveServerOrigin();
    fetch(`${origin}/api/server-info`, { headers: getTunnelHeaders(origin) })
      .then((r) =>
        r.ok && (r.headers.get('content-type') || '').includes('application/json') ? r.json() : null
      )
      .then((d: { lanUrls?: string[]; tailscaleUrls?: string[] } | null) => {
        if (d?.lanUrls) setLanInfo(d.lanUrls);
        if (d?.tailscaleUrls) setTailscaleInfo(d.tailscaleUrls);
      })
      .catch(() => {});

    if (isDesktop && window.cistekDesktop?.getDesktopSettings) {
      void window.cistekDesktop
        .getDesktopSettings()
        .then((s) => setDesktopSettings(s))
        .catch(() => {});
    }

    if (canManageBackup && company) {
      const email = getSignedInGoogleEmail();
      setGoogleEmail(email);
      if (email && hasConfiguredFirestore) {
        void getLatestCloudBackupMeta(company.id)
          .then((meta) => setBackupMeta(meta))
          .catch(() => setBackupMeta(null));
      } else {
        setBackupMeta(null);
      }
    }
  }, [open, prefs, isDesktop, canManageBackup, company]);

  if (!open) return null;

  const handleUploadCustomSound = async (
    slot: 'alert' | 'calendar' | 'chat',
    file: File | undefined
  ) => {
    if (!file) return;
    setSoundError('');
    try {
      const dataUrl = await readAudioFileAsDataUrl(file);
      const entry: CustomSoundEntry = {
        name: file.name,
        filename: file.name,
        dataUrl,
      };
      const nextMap = { ...customSounds, [slot]: entry };
      setCustomSounds(nextMap);
      const val = `custom:${slot}`;
      if (slot === 'alert') setAlertSound(val);
      if (slot === 'calendar') setCalendarSound(val);
      if (slot === 'chat') setChatSound(val);
      playCatalogSound(val, nextMap);
    } catch (err) {
      setSoundError((err as Error).message);
    }
  };

  const renderSoundRow = (
    label: string,
    slot: 'alert' | 'calendar' | 'chat',
    value: string,
    onChange: (val: string) => void
  ) => {
    const customEntry = customSounds[slot];
    return (
      <div className="space-y-1.5 rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">{label}</span>
          {customEntry && (
            <span className="max-w-[160px] truncate text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
              PC: {customEntry.name}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1.5">
          <select
            value={value}
            onChange={(e) => onChange(e.target.value)}
            className="min-h-[40px] min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs dark:border-slate-700 dark:bg-slate-900"
          >
            {customEntry && (
              <option value={`custom:${slot}`}>Audio Propio ({customEntry.name})</option>
            )}
            {SOUND_CATALOG.map((item) => (
              <option key={item.id} value={item.id}>
                {item.nombre}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => playCatalogSound(value, customSounds)}
            title="Probar sonido"
            className="inline-flex h-[40px] shrink-0 items-center gap-1 rounded-lg border border-blue-500/40 bg-blue-500/10 px-2.5 text-xs font-semibold text-blue-600 hover:bg-blue-500/20 dark:text-blue-400"
          >
            <Volume2 className="h-3.5 w-3.5" />
            <span>Probar</span>
          </button>
          <label
            title="Asignar sonido desde tu ordenador o celular"
            className="inline-flex h-[40px] shrink-0 cursor-pointer items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <Upload className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Subir</span>
            <input
              type="file"
              accept="audio/*,.mp3,.wav,.ogg,.m4a"
              className="hidden"
              onChange={(e) => void handleUploadCustomSound(slot, e.target.files?.[0])}
            />
          </label>
        </div>
      </div>
    );
  };

  const handleApplyServerUrl = async (overrideUrl?: string) => {
    const trimmed = (overrideUrl !== undefined ? overrideUrl : serverUrl).trim();
    if (overrideUrl !== undefined) setServerUrl(trimmed);
    setServerMsg('');
    setMixedBlockedUrl('');
    if (!trimmed) {
      setCustomServerBaseUrl(null);
      setSharedTailscaleUrl(null, company?.id);
      setServerMsgOk(true);
      setServerMsg('Restaurado a servidor automático. Recarga si cambiaste de servidor.');
      return;
    }
    setTestingServer(true);
    try {
      const result = await testServerConnection(trimmed);
      if (!result.ok) {
        setServerMsgOk(false);
        setServerMsg(result.error || 'No se pudo conectar con ese servidor.');
        if (result.mixedContentBlocked) setMixedBlockedUrl(result.origin);
        return;
      }
      setCustomServerBaseUrl(result.origin);
      if (result.isTailscale) setSharedTailscaleUrl(result.origin, company?.id);
      setServerUrl(result.origin);
      if (result.lanUrls.length > 0) setLanInfo(result.lanUrls);
      if (result.tailscaleUrls.length > 0) setTailscaleInfo(result.tailscaleUrls);
      setServerMsgOk(true);
      setServerMsg(
        result.isTailscale
          ? `Conectado por Tailscale a ${result.origin}. Quedó fijo en este equipo. Recarga para sincronizar.`
          : `Conectado a ${result.origin}. Recarga la app para sincronizar con ese servidor.`
      );
    } finally {
      setTestingServer(false);
    }
  };

  const handleToggleDesktopSetting = async (key: keyof DesktopSettings, value: boolean) => {
    setDesktopSettings((prev) => ({ ...prev, [key]: value }));
    if (!window.cistekDesktop?.setDesktopSettings) return;
    try {
      const updated = await window.cistekDesktop.setDesktopSettings({ [key]: value });
      setDesktopSettings(updated);
    } catch {
      // Revert silently if unavailable
    }
  };

  const handleConnectGoogleBackup = async () => {
    if (!company) return;
    setBackupBusy('google');
    setBackupMsg('');
    try {
      await googleSignIn();
      await syncCompanyToCloud(company, { username: username || 'Admin', role: role || 'admin' });
      const email = getSignedInGoogleEmail();
      setGoogleEmail(email);
      if (email && hasConfiguredFirestore) {
        const meta = await getLatestCloudBackupMeta(company.id);
        setBackupMeta(meta);
      }
      setBackupMsgOk(true);
      setBackupMsg(
        email ? `Cuenta de Google conectada (${email}).` : 'Cuenta de Google vinculada.'
      );
    } catch (err) {
      setBackupMsgOk(false);
      setBackupMsg((err as Error).message || 'No se pudo conectar con Google.');
    } finally {
      setBackupBusy(null);
    }
  };

  const handleUploadCloudBackup = async () => {
    if (!company) return;
    setBackupBusy('upload');
    setBackupMsg('');
    try {
      const res = await uploadCompanyBackupToCloud(company, username || 'Admin');
      const meta = await getLatestCloudBackupMeta(company.id);
      setBackupMeta(meta);
      const text = `Respaldo #${res.revision} subido (${res.totalRecords} registros desde ${res.hostName}).`;
      setBackupMsgOk(true);
      setBackupMsg(text);
      notify?.('Respaldo en Google', text);
    } catch (err) {
      setBackupMsgOk(false);
      setBackupMsg((err as Error).message || 'Error al subir respaldo a Google.');
    } finally {
      setBackupBusy(null);
    }
  };

  const handleRestoreCloudBackup = async () => {
    if (!company) return;
    setBackupBusy('restore');
    setBackupMsg('');
    try {
      const res = await restoreCompanyBackupFromCloud(company.id);
      setConfirmCloudRestore(false);
      const text = `Restauración completa (${res.restoredFiles} archivo(s), ${res.restoredUsers} usuario(s)).`;
      setBackupMsgOk(true);
      setBackupMsg(text);
      notify?.('Respaldo Restaurado', text);
      onBackupRestored?.();
    } catch (err) {
      setBackupMsgOk(false);
      setBackupMsg((err as Error).message || 'Error al restaurar desde Google.');
    } finally {
      setBackupBusy(null);
    }
  };

  const handleDownloadJsonBackup = async () => {
    setBackupBusy('export');
    setBackupMsg('');
    try {
      const res = await downloadPortableBackupFile();
      setBackupMsgOk(true);
      setBackupMsg(`Archivo descargado: ${res.fileName} (${res.totalRecords} registros).`);
    } catch (err) {
      setBackupMsgOk(false);
      setBackupMsg((err as Error).message || 'No se pudo exportar el respaldo.');
    } finally {
      setBackupBusy(null);
    }
  };

  const handleConfirmImportJson = async () => {
    if (!pendingJsonFile) return;
    setBackupBusy('import');
    setBackupMsg('');
    try {
      const res = await restorePortableBackupFile(pendingJsonFile);
      setPendingJsonFile(null);
      const text = `Respaldo importado (${res.restoredFiles} archivo(s), ${res.restoredUsers} usuario(s)).`;
      setBackupMsgOk(true);
      setBackupMsg(text);
      notify?.('Respaldo Importado', text);
      onBackupRestored?.();
    } catch (err) {
      setBackupMsgOk(false);
      setBackupMsg((err as Error).message || 'No se pudo importar el archivo.');
    } finally {
      setBackupBusy(null);
    }
  };

  const handleToggleRememberCompany = (checked: boolean) => {
    setRememberCompany(checked);
    if (!company) return;
    try {
      if (checked) {
        localStorage.setItem(
          REMEMBER_COMPANY_KEY,
          JSON.stringify({
            id: company.id,
            nombre: company.nombre,
            correo: company.correo,
            sys: { nombre: company.nombre },
          })
        );
        notify?.(
          'Empresa Recordada',
          'En este dispositivo solo tendrás que ingresar tu usuario y contraseña.'
        );
      } else {
        localStorage.removeItem(REMEMBER_COMPANY_KEY);
        notify?.('Empresa Olvidada', 'En el próximo inicio se pedirá nuevamente el correo.');
      }
    } catch {
      // Ignore storage error
    }
  };

  const handleChangeOwnPassword = async () => {
    setPassMsg('');
    if (!curPass.trim() || newPass.trim().length < 6) {
      setPassMsgOk(false);
      setPassMsg('Ingresa tu contraseña actual y una nueva de al menos 6 caracteres.');
      return;
    }
    if (newPass.trim() !== confirmPass.trim()) {
      setPassMsgOk(false);
      setPassMsg('La nueva contraseña y su confirmación no coinciden.');
      return;
    }
    setPassBusy(true);
    try {
      const res = await apiRequest<{ ok: boolean; message?: string }>('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({
          currentPassword: curPass.trim(),
          newPassword: newPass.trim(),
        }),
      });
      setCurPass('');
      setNewPass('');
      setConfirmPass('');
      setPassMsgOk(true);
      setPassMsg(res.message || 'Contraseña actualizada correctamente.');
      notify?.('Seguridad', 'Tu contraseña fue actualizada correctamente.');
    } catch (err) {
      setPassMsgOk(false);
      setPassMsg((err as Error).message || 'No se pudo cambiar la contraseña.');
    } finally {
      setPassBusy(false);
    }
  };

  const emitPreview = (patch: Partial<UserPreferences>) => {
    if (!onPreviewPrefs) return;
    onPreviewPrefs({
      ...prefs,
      tema,
      color_theme: colorTheme,
      custom_theme: customTheme,
      usar_colores_festivos: useSeasonalColors,
      chat_docked: chatDocked,
      chat_style: chatStyle,
      layout,
      chat_size: chatSize,
      formato_hora: formatoHora,
      notif_duration: notifDuration,
      alert_sound: alertSound,
      calendar_sound: calendarSound,
      chat_sound: chatSound,
      custom_sounds: customSounds,
      ...patch,
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onSave({
        ...prefs,
        tema,
        color_theme: colorTheme,
        custom_theme: customTheme,
        usar_colores_festivos: useSeasonalColors,
        chat_docked: chatDocked,
        chat_style: chatStyle,
        layout,
        chat_size: chatSize,
        formato_hora: formatoHora,
        notif_duration: notifDuration,
        alert_sound: alertSound,
        calendar_sound: calendarSound,
        chat_sound: chatSound,
        custom_sounds: customSounds,
      });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
      <form
        onSubmit={handleSubmit}
        className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-800 dark:bg-slate-900"
      >
        <div className="mb-5 flex items-center justify-between">
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">
            Preferencias, Alertas y Sonidos
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="flex h-10 w-10 items-center justify-center rounded-xl text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-600 dark:text-slate-300">
                Tema Visual
              </label>
              <select
                value={tema}
                onChange={(e) => {
                  const next = e.target.value as 'dark' | 'light';
                  setTema(next);
                  emitPreview({ tema: next });
                }}
                className="min-h-[42px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
              >
                <option value="dark">Modo Oscuro</option>
                <option value="light">Modo Claro</option>
              </select>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-600 dark:text-slate-300">
                Formato de Reloj
              </label>
              <select
                value={formatoHora}
                onChange={(e) => setFormatoHora(e.target.value as '12' | '24')}
                className="min-h-[42px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
              >
                <option value="12">12 Horas (AM / PM)</option>
                <option value="24">24 Horas</option>
              </select>
            </div>
          </div>

          {/* 10 Color Themes Selector + Per-User Custom Palette */}
          <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-950/60">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-800 dark:text-slate-100">
                Tus Temas de Color (PC y Android · vista previa en vivo)
              </span>
              {activeSeasonal && (
                <span className="rounded-md bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                  {activeSeasonal.emoji} {activeSeasonal.nombre}
                </span>
              )}
            </div>
            {colorLockedByCreator ? (
              <p className="text-[11px] text-amber-700 dark:text-amber-300">
                El creador estableció un tema global obligatorio para todas las empresas.
              </p>
            ) : (
              <>
                <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-5">
                  {COLOR_THEMES.map((t) => {
                    const selected = !customTheme.enabled && colorTheme === t.id;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => {
                          const nextCustom = { ...customTheme, enabled: false };
                          setColorTheme(t.id);
                          setCustomTheme(nextCustom);
                          setUseSeasonalColors(false);
                          emitPreview({
                            color_theme: t.id,
                            custom_theme: nextCustom,
                            usar_colores_festivos: false,
                          });
                        }}
                        className={`flex flex-col items-start gap-1.5 rounded-lg border p-2 text-left transition-all ${
                          selected
                            ? 'border-blue-500 bg-white ring-2 ring-blue-500/30 dark:bg-slate-900'
                            : 'border-slate-200 bg-white/70 hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900/60'
                        }`}
                      >
                        <div className="flex w-full items-center gap-1">
                          {t.swatch.map((hex, i) => (
                            <span
                              key={i}
                              className="h-3.5 flex-1 rounded-sm border border-black/10"
                              style={{ backgroundColor: hex }}
                            />
                          ))}
                        </div>
                        <span className="w-full truncate text-[10px] font-semibold text-slate-700 dark:text-slate-200">
                          {t.nombre.replace(/^(Azul|Verde|Cian|Morado|Ámbar|Rojo|Grafito|Coral|Índigo|Menta)\s+/i, '') || t.nombre}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {/* Holiday color opt-in */}
                {activeSeasonal && (
                  <label className="flex cursor-pointer items-center justify-between gap-2 rounded-lg border border-amber-500/30 bg-amber-500/5 px-3 py-2 text-[11px]">
                    <span className="font-medium text-slate-700 dark:text-slate-200">
                      {activeSeasonal.emoji} Aplicar colores festivos de <strong>{activeSeasonal.nombre}</strong> sobre mi tema
                    </span>
                    <input
                      type="checkbox"
                      checked={useSeasonalColors}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        const nextCustom = checked ? { ...customTheme, enabled: false } : customTheme;
                        setUseSeasonalColors(checked);
                        if (checked) setCustomTheme(nextCustom);
                        emitPreview({ usar_colores_festivos: checked, custom_theme: nextCustom });
                      }}
                      className="h-4 w-4 shrink-0 accent-amber-600"
                    />
                  </label>
                )}

                {/* Per-user custom palette builder */}
                <div className="space-y-2.5 rounded-lg border border-slate-200 bg-white/80 p-3 dark:border-slate-800 dark:bg-slate-900/70">
                  <label className="flex cursor-pointer items-center justify-between gap-2">
                    <div>
                      <div className="text-[11px] font-bold text-slate-800 dark:text-slate-100">
                        Crear Mi Propio Tema Personalizado
                      </div>
                      <div className="text-[10px] text-slate-500 dark:text-slate-400">
                        Se guarda en tu usuario y aplica a los 7 dashboards en todas tus sesiones.
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={customTheme.enabled}
                      onChange={(e) => {
                        const nextCustom = { ...customTheme, enabled: e.target.checked };
                        setCustomTheme(nextCustom);
                        if (e.target.checked) setUseSeasonalColors(false);
                        emitPreview({
                          custom_theme: nextCustom,
                          usar_colores_festivos: e.target.checked ? false : useSeasonalColors,
                        });
                      }}
                      className="h-4 w-4 shrink-0 accent-blue-600"
                    />
                  </label>

                  {customTheme.enabled && (
                    <div className="grid grid-cols-2 gap-2 pt-1 sm:grid-cols-4">
                      <label className="flex flex-col gap-1 text-[10px] font-semibold text-slate-600 dark:text-slate-300">
                        <span>Acento / Botones</span>
                        <input
                          type="color"
                          value={customTheme.accent}
                          onChange={(e) => {
                            const nextCustom = { ...customTheme, enabled: true, accent: e.target.value };
                            setCustomTheme(nextCustom);
                            emitPreview({ custom_theme: nextCustom, usar_colores_festivos: false });
                          }}
                          className="h-9 w-full cursor-pointer rounded-md border border-slate-300 bg-transparent p-0.5 dark:border-slate-700"
                        />
                      </label>
                      <label className="flex flex-col gap-1 text-[10px] font-semibold text-slate-600 dark:text-slate-300">
                        <span>Fondo General</span>
                        <input
                          type="color"
                          value={customTheme.bg}
                          onChange={(e) => {
                            const nextCustom = { ...customTheme, enabled: true, bg: e.target.value };
                            setCustomTheme(nextCustom);
                            emitPreview({ custom_theme: nextCustom, usar_colores_festivos: false });
                          }}
                          className="h-9 w-full cursor-pointer rounded-md border border-slate-300 bg-transparent p-0.5 dark:border-slate-700"
                        />
                      </label>
                      <label className="flex flex-col gap-1 text-[10px] font-semibold text-slate-600 dark:text-slate-300">
                        <span>Menú y Chat</span>
                        <input
                          type="color"
                          value={customTheme.panel}
                          onChange={(e) => {
                            const nextCustom = { ...customTheme, enabled: true, panel: e.target.value };
                            setCustomTheme(nextCustom);
                            emitPreview({ custom_theme: nextCustom, usar_colores_festivos: false });
                          }}
                          className="h-9 w-full cursor-pointer rounded-md border border-slate-300 bg-transparent p-0.5 dark:border-slate-700"
                        />
                      </label>
                      <label className="flex flex-col gap-1 text-[10px] font-semibold text-slate-600 dark:text-slate-300">
                        <span>Tarjetas Dashboard</span>
                        <input
                          type="color"
                          value={customTheme.card || customTheme.panel}
                          onChange={(e) => {
                            const nextCustom = { ...customTheme, enabled: true, card: e.target.value };
                            setCustomTheme(nextCustom);
                            emitPreview({ custom_theme: nextCustom, usar_colores_festivos: false });
                          }}
                          className="h-9 w-full cursor-pointer rounded-md border border-slate-300 bg-transparent p-0.5 dark:border-slate-700"
                        />
                      </label>
                      <div className="col-span-2 flex items-center gap-2 pt-1 sm:col-span-4">
                        <span className="text-[10px] font-semibold text-slate-500">Bordes:</span>
                        {([
                          { id: 'sharp', label: 'Recto' },
                          { id: 'rounded', label: 'Medio' },
                          { id: 'pill', label: 'Redondeado' },
                        ] as const).map((r) => (
                          <button
                            key={r.id}
                            type="button"
                            onClick={() => {
                              const nextCustom = { ...customTheme, enabled: true, radius: r.id };
                              setCustomTheme(nextCustom);
                              emitPreview({ custom_theme: nextCustom });
                            }}
                            className={`rounded-md border px-2.5 py-1 text-[10px] font-bold ${
                              (customTheme.radius || 'rounded') === r.id
                                ? 'border-blue-600 bg-blue-600 text-white'
                                : 'border-slate-300 text-slate-600 dark:border-slate-700 dark:text-slate-300'
                            }`}
                          >
                            {r.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </>
            )}
          </div>

          {/* Chat Visibility & Style */}
          <div className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-950/60">
            <label className="flex cursor-pointer items-center justify-between gap-3">
              <div>
                <div className="text-xs font-bold text-slate-800 dark:text-slate-100">
                  Mantener Chat Siempre Visible en PC
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Fija el chat a un costado del dashboard adaptado al diseño actual.
                </p>
              </div>
              <input
                type="checkbox"
                checked={chatDocked}
                onChange={(e) => setChatDocked(e.target.checked)}
                className="h-4 w-4 shrink-0 accent-blue-600"
              />
            </label>
            <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
              {([
                { id: 'moderno', label: 'Moderno' },
                { id: 'clasico', label: 'Clásico' },
                { id: 'burbujas', label: 'Burbujas' },
                { id: 'compacto', label: 'Compacto' },
              ] as const).map((st) => (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => setChatStyle(st.id)}
                  className={`rounded-lg border px-2.5 py-1.5 text-[11px] font-bold transition-colors ${
                    chatStyle === st.id
                      ? 'border-blue-600 bg-blue-600 text-white'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200'
                  }`}
                >
                  {st.label}
                </button>
              ))}
            </div>
          </div>

          {/* Remember Company Toggle */}
          {company && (
            <label className="flex cursor-pointer items-start justify-between gap-3 rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-3.5">
              <div className="min-w-0">
                <div className="text-xs font-bold text-slate-900 dark:text-white">
                  Recordar esta empresa en este dispositivo
                </div>
                <p className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-400">
                  Al cerrar sesión en <strong>{company.nombre}</strong>, solo se te pedirá tu{' '}
                  <strong>usuario y contraseña</strong> sin volver a escribir el correo.
                </p>
              </div>
              <input
                type="checkbox"
                checked={rememberCompany}
                onChange={(e) => handleToggleRememberCompany(e.target.checked)}
                className="mt-1 h-4 w-4 shrink-0 accent-emerald-600"
              />
            </label>
          )}

          <div className="hidden lg:block">
            <label className="mb-1.5 block text-xs font-medium text-slate-600 dark:text-slate-300">
              Ubicación del Menú en PC
            </label>
            <select
              value={layout}
              onChange={(e) =>
                setLayout(e.target.value as 'layout-left' | 'layout-right' | 'layout-bottom')
              }
              className="min-h-[42px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
            >
              <option value="layout-left">Izquierda (Panel Clásico)</option>
              <option value="layout-right">Derecha (Panel Inverso)</option>
              <option value="layout-bottom">Abajo (Barra Horizontal)</option>
            </select>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-600 dark:text-slate-300">
              Tamaño de Texto en Chat ({chatSize}px)
            </label>
            <input
              type="range"
              min={11}
              max={18}
              value={chatSize}
              onChange={(e) => setChatSize(Number(e.target.value))}
              className="w-full accent-blue-600"
            />
          </div>

          {/* NOTIFICACIONES VISIBLES Y CATÁLOGO DE 20 SONIDOS */}
          <div className="space-y-3 border-t border-slate-200 pt-4 dark:border-slate-800">
            <div className="flex items-center gap-2 text-blue-600 dark:text-blue-400">
              <Bell className="h-4 w-4" />
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Notificaciones Visibles y Catálogo (20 Sonidos)
              </h3>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-600 dark:text-slate-300">
                Tiempo Visible en Pantalla (Windows y Android)
              </label>
              <select
                value={String(notifDuration)}
                onChange={(e) => setNotifDuration(Number(e.target.value))}
                className="min-h-[42px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
              >
                <option value="5">5 segundos</option>
                <option value="10">10 segundos (Default recomendado)</option>
                <option value="15">15 segundos</option>
                <option value="20">20 segundos</option>
                <option value="30">30 segundos</option>
                <option value="60">60 segundos</option>
                <option value="0">Mantener fija hasta cerrar manualmente</option>
              </select>
            </div>

            {soundError && (
              <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300">
                {soundError}
              </div>
            )}

            {renderSoundRow('Sonido para Alertas y Tareas', 'alert', alertSound, setAlertSound)}
            {renderSoundRow(
              'Sonido para Calendario y Agenda',
              'calendar',
              calendarSound,
              setCalendarSound
            )}
            {renderSoundRow('Sonido para Mensajes y Chat', 'chat', chatSound, setChatSound)}
          </div>

          {/* SINCRONIZACIÓN MULTI-DISPOSITIVO + TAILSCALE */}
          <div className="space-y-2.5 border-t border-slate-200 pt-4 dark:border-slate-800">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-emerald-600 dark:text-emerald-400">
                <Server className="h-4 w-4" />
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  Sincronización PC EXE + Android (Tailscale / Red Local)
                </h3>
              </div>
              {isTailscaleHost(serverUrl || getEffectiveServerOrigin()) && (
                <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                  Tailscale Conectado
                </span>
              )}
            </div>

            {tailscaleInfo.length > 0 && (
              <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-2.5 text-[11px] text-slate-700 dark:text-slate-200">
                <div className="font-bold text-emerald-700 dark:text-emerald-300">
                  IP fija Tailscale detectada en esta PC (úsalas en Android o PC fuera de tu red):
                </div>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {tailscaleInfo.map((u) => (
                    <button
                      key={u}
                      type="button"
                      onClick={() => setServerUrl(u)}
                      className="rounded-lg border border-emerald-500/40 bg-white px-2.5 py-1 font-mono text-[11px] font-semibold text-emerald-700 hover:bg-emerald-50 dark:bg-slate-900 dark:text-emerald-300 dark:hover:bg-emerald-950/40"
                    >
                      {u}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {lanInfo.length > 0 && (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-2.5 text-[11px] text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300">
                <div className="font-semibold">Direcciones disponibles en tu red Wi-Fi local:</div>
                <div className="mt-1 flex flex-wrap gap-1.5 font-mono text-blue-600 dark:text-blue-400">
                  {lanInfo.map((u) => (
                    <button
                      key={u}
                      type="button"
                      onClick={() => setServerUrl(u)}
                      className="rounded-md border border-slate-200 bg-white px-2 py-0.5 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:hover:bg-slate-800"
                    >
                      {u}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-2.5 text-[11px] text-slate-600 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-300">
              <div className="font-bold text-slate-800 dark:text-slate-100">
                Conectar con Tailscale en 3 pasos:
              </div>
              <ol className="mt-1 list-decimal space-y-0.5 pl-4 text-[10.5px]">
                <li>Instala <strong>Tailscale</strong> en tu PC servidor y en tu Android/tablet (misma cuenta).</li>
                <li>Verifica que ambos estén en verde (<strong>Connected</strong>) en la app de Tailscale.</li>
                <li>
                  En celular/tablet pulsa <strong>Escanear QR</strong> apuntando a la PC. Si no tiene cámara o es otra PC, escribe abajo la IP <span className="font-mono">100.x.x.x</span> y pulsa <strong>Probar y Fijar</strong>.
                </li>
              </ol>
            </div>

            <ServerQrPairing
              currentUrl={serverUrl || getEffectiveServerOrigin()}
              tailscaleUrls={tailscaleInfo}
              lanUrls={lanInfo}
              companyId={company?.id}
              companyName={company?.nombre}
              onScanned={(payload) => {
                if (payload.companyId && payload.companyName) {
                  try {
                    localStorage.setItem(
                      'cistek_remembered_company',
                      JSON.stringify({ id: payload.companyId, nombre: payload.companyName })
                    );
                  } catch {
                    // ignore storage error
                  }
                }
                void handleApplyServerUrl(payload.url);
              }}
            />

            <div className="flex gap-2">
              <input
                type="text"
                value={serverUrl}
                onChange={(e) => setServerUrl(e.target.value)}
                onBlur={() => {
                  if (serverUrl.trim()) setServerUrl(normalizeBaseUrl(serverUrl));
                }}
                placeholder="Ej. 100.85.12.34 (Tailscale) o mi-pc.ts.net"
                className="min-h-[40px] flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
              />
              <button
                type="button"
                disabled={testingServer}
                onClick={() => void handleApplyServerUrl()}
                className="min-h-[40px] rounded-xl border border-slate-300 px-3 text-xs font-semibold hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:hover:bg-slate-800"
              >
                {testingServer ? 'Probando...' : 'Probar y Fijar'}
              </button>
            </div>
            {serverMsg && (
              <div
                className={`space-y-2 rounded-xl border px-3 py-2 text-[11px] font-medium ${
                  serverMsgOk
                    ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                    : 'border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300'
                }`}
              >
                <p>{serverMsg}</p>
                {mixedBlockedUrl && (
                  <button
                    type="button"
                    onClick={() => {
                      const origin = normalizeBaseUrl(mixedBlockedUrl || serverUrl);
                      setSharedTailscaleUrl(origin, company?.id);
                      setServerUrl(origin);
                      setMixedBlockedUrl('');
                      setServerMsgOk(true);
                      setServerMsg(`IP ${origin} guardada para QR y Compartir. Ya puedes mostrar el QR o compartirla a tus celulares/tablets.`);
                    }}
                    className="rounded-lg bg-emerald-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-emerald-700"
                  >
                    Guardar IP para QR / Compartir
                  </button>
                )}
              </div>
            )}
          </div>

          {/* SERVIDOR LOCAL Y RESPALDO EN GOOGLE */}
          {(isDesktop || canManageBackup) && (
            <div className="space-y-3 border-t border-slate-200 pt-4 dark:border-slate-800">
              <div className="flex items-center gap-2 text-indigo-600 dark:text-indigo-400">
                <HardDrive className="h-4 w-4" />
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  Servidor Local y Respaldo en Google
                </h3>
              </div>

              {isDesktop && (
                <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950">
                  <label className="flex cursor-pointer items-center justify-between gap-3 text-xs text-slate-700 dark:text-slate-200">
                    <span>Iniciar automáticamente al encender Windows</span>
                    <input
                      type="checkbox"
                      checked={desktopSettings.autoStart}
                      onChange={(e) => void handleToggleDesktopSetting('autoStart', e.target.checked)}
                      className="h-4 w-4 accent-blue-600"
                    />
                  </label>
                  <label className="flex cursor-pointer items-center justify-between gap-3 text-xs text-slate-700 dark:text-slate-200">
                    <span>Mantener servidor en segundo plano al cerrar la ventana (X)</span>
                    <input
                      type="checkbox"
                      checked={desktopSettings.minimizeToTray}
                      onChange={(e) =>
                        void handleToggleDesktopSetting('minimizeToTray', e.target.checked)
                      }
                      className="h-4 w-4 accent-blue-600"
                    />
                  </label>
                  <label className="flex cursor-pointer items-center justify-between gap-3 text-xs text-slate-700 dark:text-slate-200">
                    <span>Subir respaldo automático a Google al salir por completo</span>
                    <input
                      type="checkbox"
                      checked={desktopSettings.backupOnQuit}
                      onChange={(e) =>
                        void handleToggleDesktopSetting('backupOnQuit', e.target.checked)
                      }
                      className="h-4 w-4 accent-blue-600"
                    />
                  </label>
                </div>
              )}

              {canManageBackup && (
                <div className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-xs">
                      <Cloud className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
                      <span className="font-semibold text-slate-700 dark:text-slate-200">
                        {googleEmail ? `Google: ${googleEmail}` : 'Google no conectado'}
                      </span>
                    </div>
                    {!googleEmail && hasConfiguredFirestore && (
                      <button
                        type="button"
                        disabled={backupBusy !== null}
                        onClick={() => void handleConnectGoogleBackup()}
                        className="rounded-lg bg-blue-600 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
                      >
                        {backupBusy === 'google' ? 'Conectando...' : 'Conectar cuenta de Google'}
                      </button>
                    )}
                  </div>

                  {hasConfiguredFirestore && backupMeta && (
                    <div className="rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-[11px] text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
                      Último respaldo: <strong>#{backupMeta.revision}</strong> ·{' '}
                      {backupMeta.totalRecords} registros · Equipo {backupMeta.hostName}
                      {backupMeta.updatedAtIso
                        ? ` · ${new Date(backupMeta.updatedAtIso).toLocaleString('es-MX')}`
                        : ''}
                    </div>
                  )}

                  {hasConfiguredFirestore && (
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <button
                        type="button"
                        disabled={backupBusy !== null || !googleEmail}
                        onClick={() => void handleUploadCloudBackup()}
                        className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-3 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                      >
                        <CloudUpload className="h-3.5 w-3.5" />
                        <span>
                          {backupBusy === 'upload' ? 'Subiendo...' : 'Subir respaldo a Google'}
                        </span>
                      </button>
                      <button
                        type="button"
                        disabled={backupBusy !== null || !googleEmail}
                        onClick={() => setConfirmCloudRestore(true)}
                        className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg border border-amber-500/50 bg-amber-500/10 px-3 text-xs font-semibold text-amber-700 hover:bg-amber-500/20 disabled:opacity-50 dark:text-amber-300"
                      >
                        <CloudDownload className="h-3.5 w-3.5" />
                        <span>Restaurar desde Google</span>
                      </button>
                    </div>
                  )}

                  {confirmCloudRestore && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-400 bg-amber-50 px-3 py-2 text-[11px] text-amber-900 dark:border-amber-700 dark:bg-amber-950/50 dark:text-amber-200">
                      <span>
                        Se guardará una copia local de seguridad antes de reemplazar los datos. ¿Continuar?
                      </span>
                      <div className="flex gap-1.5">
                        <button
                          type="button"
                          onClick={() => setConfirmCloudRestore(false)}
                          className="rounded-md border border-slate-300 bg-white px-2.5 py-1 font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                        >
                          No
                        </button>
                        <button
                          type="button"
                          disabled={backupBusy !== null}
                          onClick={() => void handleRestoreCloudBackup()}
                          className="rounded-md bg-amber-600 px-2.5 py-1 font-semibold text-white hover:bg-amber-700 disabled:opacity-60"
                        >
                          {backupBusy === 'restore' ? 'Restaurando...' : 'Sí, restaurar'}
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-1 gap-2 border-t border-slate-200 pt-2 dark:border-slate-800 sm:grid-cols-2">
                    <button
                      type="button"
                      disabled={backupBusy !== null}
                      onClick={() => void handleDownloadJsonBackup()}
                      className="inline-flex min-h-[36px] items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span>{backupBusy === 'export' ? 'Exportando...' : 'Descargar .json'}</span>
                    </button>
                    <button
                      type="button"
                      disabled={backupBusy !== null}
                      onClick={() => jsonInputRef.current?.click()}
                      className="inline-flex min-h-[36px] items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      <Upload className="h-3.5 w-3.5" />
                      <span>Importar .json</span>
                    </button>
                    <input
                      ref={jsonInputRef}
                      type="file"
                      accept=".json,application/json"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0] || null;
                        e.target.value = '';
                        setPendingJsonFile(file);
                      }}
                    />
                  </div>

                  {pendingJsonFile && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-blue-400 bg-blue-50 px-3 py-2 text-[11px] text-blue-900 dark:border-blue-800 dark:bg-blue-950/40 dark:text-blue-200">
                      <span className="truncate">Importar {pendingJsonFile.name}?</span>
                      <div className="flex gap-1.5">
                        <button
                          type="button"
                          onClick={() => setPendingJsonFile(null)}
                          className="rounded-md border border-slate-300 bg-white px-2.5 py-1 font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                        >
                          Cancelar
                        </button>
                        <button
                          type="button"
                          disabled={backupBusy !== null}
                          onClick={() => void handleConfirmImportJson()}
                          className="rounded-md bg-blue-600 px-2.5 py-1 font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
                        >
                          {backupBusy === 'import' ? 'Importando...' : 'Confirmar'}
                        </button>
                      </div>
                    </div>
                  )}

                  {backupMsg && (
                    <p
                      className={`text-[11px] font-medium ${
                        backupMsgOk
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-red-600 dark:text-red-400'
                      }`}
                    >
                      {backupMsg}
                    </p>
                  )}
                </div>
              )}
            </div>
          )}

          {/* CAMBIAR MI CONTRASEÑA */}
          {company && (
            <div className="space-y-2.5 border-t border-slate-200 pt-4 dark:border-slate-800">
              <div className="flex items-center gap-2 text-blue-600 dark:text-blue-400">
                <KeyRound className="h-4 w-4" />
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  Cambiar mi Contraseña{username ? ` (${username})` : ''}
                </h3>
              </div>
              <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950">
                <input
                  type="password"
                  autoComplete="current-password"
                  value={curPass}
                  onChange={(e) => setCurPass(e.target.value)}
                  placeholder="Contraseña actual"
                  className="min-h-[40px] w-full rounded-lg border border-slate-200 bg-white px-3 text-xs dark:border-slate-700 dark:bg-slate-900"
                />
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <input
                    type="password"
                    autoComplete="new-password"
                    value={newPass}
                    onChange={(e) => setNewPass(e.target.value)}
                    placeholder="Nueva contraseña (mín. 6)"
                    className="min-h-[40px] w-full rounded-lg border border-slate-200 bg-white px-3 text-xs dark:border-slate-700 dark:bg-slate-900"
                  />
                  <input
                    type="password"
                    autoComplete="new-password"
                    value={confirmPass}
                    onChange={(e) => setConfirmPass(e.target.value)}
                    placeholder="Confirmar nueva"
                    className="min-h-[40px] w-full rounded-lg border border-slate-200 bg-white px-3 text-xs dark:border-slate-700 dark:bg-slate-900"
                  />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    disabled={passBusy}
                    onClick={() => void handleChangeOwnPassword()}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-blue-600 px-3 text-xs font-bold text-white hover:bg-blue-700 disabled:opacity-60"
                  >
                    <KeyRound className="h-3.5 w-3.5" />
                    <span>{passBusy ? 'Actualizando...' : 'Actualizar Contraseña'}</span>
                  </button>
                  {passMsg && (
                    <span
                      className={`text-[11px] font-semibold ${
                        passMsgOk
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-red-600 dark:text-red-400'
                      }`}
                    >
                      {passMsg}
                    </span>
                  )}
                </div>
              </div>
            </div>
          )}

          {onOpenTutorial && (
            <div className="rounded-xl border border-indigo-200 bg-indigo-50/70 p-4 dark:border-indigo-900/50 dark:bg-indigo-950/30">
              <div className="mb-2 flex items-center gap-2 text-sm font-bold text-indigo-700 dark:text-indigo-300">
                <BookOpen className="h-4 w-4" />
                <span>Tutorial del Sistema</span>
              </div>
              <p className="mb-3 text-[11px] text-slate-600 dark:text-slate-300">
                Vuelve a ver el recorrido completo o elige un apartado específico para repasar sus funciones.
              </p>
              <div className="flex flex-col gap-2 sm:flex-row">
                <select
                  value={tutorialPick}
                  onChange={(e) => setTutorialPick(e.target.value)}
                  className="min-h-[40px] flex-1 rounded-lg border border-slate-200 bg-white px-3 text-xs dark:border-slate-700 dark:bg-slate-900"
                >
                  <option value="all">Tutorial completo (todos los apartados)</option>
                  {TUTORIAL_SECTIONS.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.title}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenTutorial(tutorialPick === 'all' ? null : tutorialPick);
                  }}
                  className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg bg-indigo-600 px-4 text-xs font-bold text-white hover:bg-indigo-700"
                >
                  <BookOpen className="h-3.5 w-3.5" />
                  <span>Ver Tutorial</span>
                </button>
              </div>
            </div>
          )}
        </div>

        <div className="mt-6 flex gap-2">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] flex-1 rounded-xl border border-slate-200 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={saving}
            className="min-h-[44px] flex-1 rounded-xl bg-blue-600 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
          >
            {saving ? 'Guardando...' : 'Aplicar Cambios'}
          </button>
        </div>
      </form>
    </div>
  );
};
