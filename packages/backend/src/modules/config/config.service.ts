import path from 'node:path';
import { Injectable } from '@nestjs/common';
import { ConfigurationService } from '@/core/config/configuration.service';
import { FilesystemService } from '@/core/filesystem/filesystem.service';
import { AppsService } from '@/modules/apps/apps.service';
import { createAppUrn } from '@/common/helpers/app-helpers';
import fs from 'node:fs';

const STATE_DIR = '/data/state';
const DEMO_DIR = path.join(process.cwd(), 'json');
const TIME_MACHINE_DEFAULTS = {
  enabled: false,
  quota: '500G',
  username: 'smadmin',
  password: 'smadmin',
  share: 'TimeMachine',
  mountpoint: '/mnt/timemachine',
  status: 'not_configured',
} as const;
const SMB_SHARES_DEFAULTS = {
  enabled: false,
  username: 'smadmin',
  status: 'not_configured',
} as const;

type SmbShare = { id: string; name: string; quota: string; type: 'macos' | 'windows'; dataset?: string; mountpoint?: string };

@Injectable()
export class ConfigService {
  constructor(
    private readonly config: ConfigurationService,
    private readonly fs: FilesystemService,
    private readonly apps: AppsService,
  ) {}

  async getInternalIp() {
    const conf = this.config.getConfig();
    // internalIp is exposed on the root level and in userSettings.listenIp
    return conf.internalIp || conf.userSettings.internalIp || '127.0.0.1';
  }

  async verifyIpv6(): Promise<{ supported: boolean; ipv6?: string; message: string }> {
    const stateDir = this.getStateDir();
    const ipv6File = path.join(stateDir, 'ipv6.txt');

    // Write "ipv6" to command.txt to trigger the shell watcher
    const { mtimeMs } = await this.writeCommand('ipv6');

    // Wait for ipv6.txt to be written/updated by the watcher
    try {
      await this.waitForStableFile(ipv6File, mtimeMs, { timeoutMs: 30000, pollMs: 1000, stableForMs: 1500 });
    } catch {
      // Timed out waiting; fall through to read whatever is there
    }

    // Read ipv6.txt
    try {
      if (await this.fs.pathExists(ipv6File)) {
        const text = await this.fs.readTextFile(ipv6File);
        const trimmed = (text || '').trim();
        if (trimmed && trimmed.toLowerCase() !== 'not found') {
          return { supported: true, ipv6: trimmed, message: 'Supports Jitsi Meet' };
        }
      }
    } catch {
      // ignore
    }

    return {
      supported: false,
      message: 'Does not support Jitsi Meet',
    };
  }


  async getJellyfinStatus() {
    return this.getAppStatusByName('jellyfin');
  }

  async getInstalledAppsForUsb(): Promise<{ nextcloud: boolean; jellyfin: boolean; immich: boolean }> {
    const apps = ['nextcloud', 'jellyfin', 'immich'];
    const installed = await this.apps.getInstalledApps();
    const result = { nextcloud: false, jellyfin: false, immich: false };

    for (const appName of apps) {
      const app = installed.find((a) => a?.app?.appName === appName);
      result[appName as keyof typeof result] = !!app;
    }

    return result;
  }

  private async getAppStatusByName(name: string) {
    const installed = await this.apps.getInstalledApps();
    const app = installed.find((a) => a?.app?.appName === name);
    if (!app) return { installed: false } as const;
    const urn = createAppUrn(name as 'jellyfin', app.app.appStoreSlug);
    return { installed: true, urn } as const;
  }


  private normalizeTimeMachineQuota(quota: string) {
    const normalized = String(quota || '')
      .trim()
      .toUpperCase();
    if (!/^[1-9][0-9]*(M|G|T)$/.test(normalized)) {
      throw new Error('Quota must use a positive size ending in M, G, or T');
    }

    return normalized;
  }

  private async readTimeMachineDesiredConfig(): Promise<{ enabled: boolean; quota: string }> {
    const file = path.join(this.getStateDir(), 'timemachine.json');
    try {
      const text = await this.fs.readTextFile(file);
      const data = JSON.parse(text || 'null');
      return {
        enabled: Boolean(data?.enabled),
        quota: this.normalizeTimeMachineQuota(data?.quota || TIME_MACHINE_DEFAULTS.quota),
      };
    } catch {
      return { enabled: TIME_MACHINE_DEFAULTS.enabled, quota: TIME_MACHINE_DEFAULTS.quota };
    }
  }

  private async readTimeMachineStatusFile() {
    const file = path.join(this.getStateDir(), 'timemachine_status.json');
    try {
      const text = await this.fs.readTextFile(file);
      const data = JSON.parse(text || 'null');
      if (!data || typeof data !== 'object') return {};
      return data as Record<string, unknown>;
    } catch {
      return {};
    }
  }

  private async waitForTimeMachineStatus(minMtimeMs: number) {
    const statusFile = path.join(this.getStateDir(), 'timemachine_status.json');
    try {
      await this.waitForStableFile(statusFile, minMtimeMs, { timeoutMs: 4000, pollMs: 500, stableForMs: 500 });
      return await this.readTimeMachineStatusFile();
    } catch {
      return { status: 'pending', message: 'Time Machine configuration update has been queued' };
    }
  }

  async getTimeMachineConfig() {
    const desired = await this.readTimeMachineDesiredConfig();
    const latestStatus = await this.readTimeMachineStatusFile();
    return this.buildTimeMachineResponse(desired, latestStatus);
  }

  async writeTimeMachineConfig(body: { enabled: boolean; quota: string }) {
    const desired = {
      enabled: Boolean(body.enabled),
      quota: this.normalizeTimeMachineQuota(body.quota),
    };

    const stateDir = this.getStateDir();
    await this.fs.createDirectory(stateDir);

    const configFile = path.join(stateDir, 'timemachine.json');
    await this.fs.writeTextFile(configFile, JSON.stringify({ ...desired, updatedAt: new Date().toISOString() }, null, 2));

    let mtimeMs = Date.now();
    try {
      const st = await fs.promises.stat(configFile);
      mtimeMs = st.mtimeMs;
    } catch {}

    const latestStatus = await this.waitForTimeMachineStatus(mtimeMs);
    return this.buildTimeMachineResponse(desired, latestStatus);
  }

  private buildTimeMachineResponse(desired: { enabled: boolean; quota: string }, latestStatus: Record<string, unknown>) {
    const response: {
      enabled: boolean;
      quota: string;
      username: string;
      password: string;
      share: string;
      mountpoint: string;
      status: string;
      message?: string;
      error?: string;
    } = {
      enabled: desired.enabled,
      quota: desired.quota,
      username: typeof latestStatus.username === 'string' && latestStatus.username ? latestStatus.username : TIME_MACHINE_DEFAULTS.username,
      password: typeof latestStatus.password === 'string' && latestStatus.password ? latestStatus.password : TIME_MACHINE_DEFAULTS.password,
      share: typeof latestStatus.share === 'string' && latestStatus.share ? latestStatus.share : TIME_MACHINE_DEFAULTS.share,
      mountpoint: typeof latestStatus.mountpoint === 'string' && latestStatus.mountpoint ? latestStatus.mountpoint : TIME_MACHINE_DEFAULTS.mountpoint,
      status: typeof latestStatus.status === 'string' && latestStatus.status ? latestStatus.status : TIME_MACHINE_DEFAULTS.status,
    };

    if (typeof latestStatus.message === 'string') {
      response.message = latestStatus.message;
    }
    if (typeof latestStatus.error === 'string') {
      response.error = latestStatus.error;
    }

    return response;
  }

  private normalizeSmbShareType(typeValue: unknown): SmbShare['type'] {
    const normalized = String(typeValue || 'macos')
      .trim()
      .toLowerCase();
    if (normalized !== 'macos' && normalized !== 'windows') {
      throw new Error('Share type must be macos or windows');
    }

    return normalized;
  }

  private normalizeSmbShareId(id: unknown) {
    const normalized = String(id || '').trim();
    if (!/^[a-z0-9][a-z0-9_-]{0,62}$/.test(normalized)) {
      throw new Error('Share id must start with a lowercase letter or number and contain only lowercase letters, numbers, underscores, and dashes');
    }

    return normalized;
  }

  private normalizeSmbShareName(name: unknown) {
    const normalized = String(name || '').trim();
    if (!/^[A-Za-z0-9][A-Za-z0-9_ -]{0,62}$/.test(normalized)) {
      throw new Error('Share name must start with a letter or number and contain only letters, numbers, spaces, underscores, and dashes');
    }

    return normalized;
  }

  private normalizeSmbShares(
    shares: Array<{ id?: string; name: string; quota: string; type?: string; dataset?: string; mountpoint?: string }>,
  ): SmbShare[] {
    const seenIds = new Set<string>();
    const seenNames = new Set<string>();
    const normalizedShares = (shares || []).map((share) => {
      const normalized: SmbShare = {
        id: this.normalizeSmbShareId(share.id),
        name: this.normalizeSmbShareName(share.name),
        quota: this.normalizeTimeMachineQuota(share.quota),
        type: this.normalizeSmbShareType(share.type),
      };

      if (typeof share.dataset === 'string' && share.dataset.trim()) {
        normalized.dataset = share.dataset.trim();
      }
      if (typeof share.mountpoint === 'string' && share.mountpoint.trim()) {
        normalized.mountpoint = share.mountpoint.trim();
      }

      const idKey = normalized.id.toLowerCase();
      if (seenIds.has(idKey)) {
        throw new Error(`Duplicate share id: ${normalized.id}`);
      }
      seenIds.add(idKey);

      const nameKey = normalized.name.toLowerCase();
      if (seenNames.has(nameKey)) {
        throw new Error(`Duplicate share name: ${normalized.name}`);
      }
      seenNames.add(nameKey);

      return normalized;
    });

    return normalizedShares;
  }

  private quotaToBytes(quota: string) {
    const normalized = this.normalizeTimeMachineQuota(quota);
    const value = Number(normalized.slice(0, -1));
    const unit = normalized.slice(-1);
    const multiplier = unit === 'T' ? 1024 ** 4 : unit === 'G' ? 1024 ** 3 : 1024 ** 2;
    return value * multiplier;
  }

  private async getSmbStorageInfo(): Promise<{ storageTotalBytes: number; storageFreeBytes: number }> {
    const stateDir = this.getStateDir();
    const candidates = [path.join(stateDir, 'system_status.tmp'), path.join(stateDir, 'system_status')];

    for (const file of candidates) {
      try {
        const text = await this.fs.readTextFile(file);
        const data = JSON.parse(text || 'null');
        if (data && typeof data === 'object') {
          const total = Number((data as any).totalSize);
          const free = Number((data as any).totalFree);
          if (Number.isFinite(total) && total > 0) {
            return {
              storageTotalBytes: total,
              storageFreeBytes: Number.isFinite(free) && free >= 0 ? free : 0,
            };
          }
        }
      } catch {
        // Try the next status file.
      }
    }

    return { storageTotalBytes: 0, storageFreeBytes: 0 };
  }

  private async readSmbSharesDesiredConfig(): Promise<{ enabled: boolean; shares: SmbShare[] }> {
    const file = path.join(this.getStateDir(), 'shares.json');
    try {
      const text = await this.fs.readTextFile(file);
      const data = JSON.parse(text || 'null');
      const shares = Array.isArray(data?.shares) ? this.normalizeSmbShares(data.shares) : [];
      return { enabled: Boolean(data?.enabled), shares };
    } catch {
      const timeMachine = await this.readTimeMachineDesiredConfig();
      if (timeMachine.enabled) {
        return { enabled: true, shares: [{ id: 'timemachine', name: 'TimeMachine', quota: timeMachine.quota, type: 'macos' }] };
      }

      return { enabled: SMB_SHARES_DEFAULTS.enabled, shares: [] };
    }
  }

  private async readSmbSharesStatusFile() {
    const file = path.join(this.getStateDir(), 'shares_status.json');
    try {
      const text = await this.fs.readTextFile(file);
      const data = JSON.parse(text || 'null');
      if (!data || typeof data !== 'object') return {};
      return data as Record<string, unknown>;
    } catch {
      return {};
    }
  }

  private async waitForSmbSharesStatus(minMtimeMs: number) {
    const statusFile = path.join(this.getStateDir(), 'shares_status.json');
    try {
      await this.waitForStableFile(statusFile, minMtimeMs, { timeoutMs: 4000, pollMs: 500, stableForMs: 500 });
      return await this.readSmbSharesStatusFile();
    } catch {
      return { status: 'saved', message: 'SMB shares saved' };
    }
  }

  private async writeJsonFileAtomic(filePath: string, data: unknown) {
    await this.fs.createDirectory(path.dirname(filePath));
    const tmpPath = `${filePath}.tmp.${Date.now()}`;
    await fs.promises.writeFile(tmpPath, `${JSON.stringify(data, null, 2)}\r\n`, 'utf8');
    await fs.promises.rename(tmpPath, filePath);
  }

  async getSmbSharesConfig() {
    const desired = await this.readSmbSharesDesiredConfig();
    const latestStatus = await this.readSmbSharesStatusFile();
    return this.buildSmbSharesResponse(desired, latestStatus, await this.getSmbStorageInfo());
  }

  async writeSmbSharesConfig(body: {
    enabled: boolean;
    password?: string;
    deleteShares?: string[];
    shares: Array<{ id?: string; name: string; quota: string; type?: string; dataset?: string; mountpoint?: string }>;
  }) {
    const desired = {
      enabled: Boolean(body.enabled),
      shares: this.normalizeSmbShares(body.shares || []),
    };
    const password = typeof body.password === 'string' ? body.password : '';
    const deleteShares = Array.from(new Set((body.deleteShares || []).map((id) => this.normalizeSmbShareId(id))));
    const storage = await this.getSmbStorageInfo();

    if (storage.storageTotalBytes > 0) {
      const requestedBytes = desired.shares.reduce((sum, share) => sum + this.quotaToBytes(share.quota), 0);
      if (requestedBytes > storage.storageTotalBytes) {
        throw new Error('Total share quotas cannot be greater than total disk space');
      }
    }

    const activeIds = new Set(desired.shares.map((share) => share.id));
    const conflictingDelete = deleteShares.find((id) => activeIds.has(id));
    if (conflictingDelete) {
      throw new Error(`Share ${conflictingDelete} exists in both shares and deleteShares`);
    }

    const payload: { enabled: boolean; username: string; shares: SmbShare[]; password?: string; deleteShares: string[]; updatedAt: string } = {
      enabled: desired.enabled,
      username: SMB_SHARES_DEFAULTS.username,
      shares: desired.shares,
      deleteShares,
      updatedAt: new Date().toISOString(),
    };

    if (password.trim()) {
      payload.password = password;
    }

    const configFile = path.join(this.getStateDir(), 'shares.json');
    await this.writeJsonFileAtomic(configFile, payload);

    let mtimeMs = Date.now();
    try {
      const st = await fs.promises.stat(configFile);
      mtimeMs = st.mtimeMs;
    } catch {}

    const appliedStatus = await this.waitForSmbSharesStatus(mtimeMs);
    return this.buildSmbSharesResponse(desired, appliedStatus, storage);
  }

  async updateSmbShare(id: string, body: { name?: string; quota?: string; type?: string }) {
    const shareId = this.normalizeSmbShareId(id);
    const desired = await this.readSmbSharesDesiredConfig();
    const shareIndex = desired.shares.findIndex((share) => share.id === shareId);
    if (shareIndex === -1) {
      throw new Error(`SMB share not found: ${shareId}`);
    }
    const existingShare = desired.shares[shareIndex];
    if (!existingShare) {
      throw new Error(`SMB share not found: ${shareId}`);
    }

    const nextShares = [...desired.shares];
    const updatedShare = this.normalizeSmbShares([
      {
        id: shareId,
        name: body.name ?? existingShare.name,
        quota: body.quota ?? existingShare.quota,
        type: body.type ?? existingShare.type,
        dataset: existingShare.dataset,
        mountpoint: existingShare.mountpoint,
      },
    ])[0];
    if (!updatedShare) {
      throw new Error('Invalid SMB share update');
    }
    nextShares[shareIndex] = updatedShare;

    return this.writeSmbSharesConfig({
      enabled: desired.enabled,
      shares: nextShares,
    });
  }

  private buildSmbSharesResponse(
    desired: { enabled: boolean; shares: SmbShare[] },
    latestStatus: Record<string, unknown>,
    storage: { storageTotalBytes: number; storageFreeBytes: number },
  ) {
    const statusAppliedShares = Array.isArray(latestStatus.appliedShares)
      ? latestStatus.appliedShares
          .filter((share: any) => share && typeof share === 'object')
          .map((share: any) => ({
            id: typeof share.id === 'string' ? share.id : '',
            name: typeof share.name === 'string' ? share.name : '',
            quota: typeof share.quota === 'string' ? share.quota : '',
            type: typeof share.type === 'string' ? share.type : 'macos',
            dataset: typeof share.dataset === 'string' ? share.dataset : '',
            mountpoint: typeof share.mountpoint === 'string' ? share.mountpoint : '',
          }))
          .filter((share) => share.id && share.name && share.quota && share.dataset && share.mountpoint)
      : [];
    const appliedById = new Map(statusAppliedShares.map((share) => [share.id, share]));
    const appliedShares = desired.enabled
      ? desired.shares.map((share) => {
          const applied = appliedById.get(share.id);
          if (applied) return applied;

          return {
            ...share,
            dataset: `mypool/${share.id}`,
            mountpoint: `/mnt/backup/${share.id}`,
          };
        })
      : [];

    const response: {
      enabled: boolean;
      username: string;
      shares: SmbShare[];
      appliedShares: Array<{ id: string; name: string; quota: string; type: string; dataset: string; mountpoint: string }>;
      passwordSet: boolean;
      storageTotalBytes: number;
      storageFreeBytes: number;
      status: string;
      message?: string;
      error?: string;
      quotaDetails?: {
        id?: string;
        share?: string;
        dataset?: string;
        requestedQuota?: string;
        currentQuota?: string;
        currentUsed?: string;
        zfsError?: string;
      };
    } = {
      enabled: desired.enabled,
      username: SMB_SHARES_DEFAULTS.username,
      shares: desired.shares,
      appliedShares,
      passwordSet: latestStatus.passwordSet === true,
      storageTotalBytes: storage.storageTotalBytes,
      storageFreeBytes: storage.storageFreeBytes,
      status: typeof latestStatus.status === 'string' && latestStatus.status ? latestStatus.status : SMB_SHARES_DEFAULTS.status,
    };

    if (typeof latestStatus.message === 'string') {
      response.message = latestStatus.message;
    }
    if (typeof latestStatus.error === 'string') {
      response.error = latestStatus.error;
    }
    if (latestStatus.quotaDetails && typeof latestStatus.quotaDetails === 'object' && !Array.isArray(latestStatus.quotaDetails)) {
      const details = latestStatus.quotaDetails as Record<string, unknown>;
      response.quotaDetails = {
        id: typeof details.id === 'string' ? details.id : undefined,
        share: typeof details.share === 'string' ? details.share : undefined,
        dataset: typeof details.dataset === 'string' ? details.dataset : undefined,
        requestedQuota: typeof details.requestedQuota === 'string' ? details.requestedQuota : undefined,
        currentQuota: typeof details.currentQuota === 'string' ? details.currentQuota : undefined,
        currentUsed: typeof details.currentUsed === 'string' ? details.currentUsed : undefined,
        zfsError: typeof details.zfsError === 'string' ? details.zfsError : undefined,
      };
    }

    return response;
  }

  // ====== Duplicates helpers (file-based state) ======
  private getStateDir() {
    try {
      const dirs = this.config.getConfig()?.directories || {};
      // prefer explicit dataDir + '/state', fallback to constant
      if (dirs.dataDir) return path.join(dirs.dataDir, 'state');
    } catch {}
    return STATE_DIR;
  }

  async listUsersFromState(): Promise<string[]> {
    const primary = path.join(this.getStateDir(), 'user_list.json');
    const fallback = path.join(DEMO_DIR, 'user_list.json');
    const file = (await this.fs.pathExists(primary)) ? primary : fallback;
    try {
      const text = await this.fs.readTextFile(file);
      const arr = JSON.parse(text || '[]');
      if (!Array.isArray(arr)) return [];
      return arr.filter((it: any) => it && typeof it === 'object' && typeof it.user === 'string').map((it: any) => String(it.user));
    } catch {
      return [];
    }
  }

  private async loadUserMap(): Promise<Record<string, string>> {
    const primary = path.join(this.getStateDir(), 'user_list.json');
    const fallback = path.join(DEMO_DIR, 'user_list.json');
    const file = (await this.fs.pathExists(primary)) ? primary : fallback;
    try {
      const text = await this.fs.readTextFile(file);
      const arr = JSON.parse(text || '[]');
      const map: Record<string, string> = {};
      if (Array.isArray(arr)) {
        for (const it of arr) {
          if (it && typeof it === 'object' && typeof it.user === 'string' && typeof it.path === 'string') {
            map[String(it.user)] = String(it.path);
          }
        }
      }
      return map;
    } catch {
      return {};
    }
  }

  async writeSelectedUserPath(username: string): Promise<{ ok: boolean; path?: string }> {
    const map = await this.loadUserMap();
    const p = map[username];
    if (!p) return { ok: false };
    const stateDir = this.getStateDir();
    const filePath = path.join(stateDir, 'path.txt');
    const userFilePath = path.join(stateDir, 'selected_user.txt');
    await this.fs.createDirectory(stateDir);
    await this.fs.writeTextFile(filePath, p);
    // Persist the selected username so we can match rmlint output files per user
    await this.fs.writeTextFile(userFilePath, username);
    return { ok: true, path: p };
  }

  private async findRmlintFile(): Promise<string | null> {
    // Pick the latest rmlint-output-<username>-*.json from the state dir when a user is selected,
    // falling back to any rmlint-output-*.json if no username is available.
    //
    // IMPORTANT: rmlint can take a long time to scan (especially on large Nextcloud user directories).
    // The UI expects this function to *wait* until an output file is generated.

    const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

    // By default we wait indefinitely (timeout disabled), because the UI shows a loading state until
    // the rmlint output is ready. Set RMLINT_OUTPUT_WAIT_TIMEOUT_MS to enforce a hard upper bound.
    // Use 0 to disable the timeout.
    const timeoutMs = Number(process.env.RMLINT_OUTPUT_WAIT_TIMEOUT_MS ?? 0);
    const pollIntervalMs = Number(process.env.RMLINT_OUTPUT_WAIT_POLL_MS ?? 1000);
    const stableForMs = Number(process.env.RMLINT_OUTPUT_STABLE_FOR_MS ?? 1500);

    const startedAt = Date.now();

    // Read selected username (written by writeSelectedUserPath). We'll use it to prefer per-user output.
    const dir = this.getStateDir();

    // If path.txt exists, treat its mtime as the "scan trigger" timestamp. This avoids returning stale
    // output files that might still be present from a previous run.
    let minOutputMtimeMs = 0;
    const pathFile = path.join(dir, 'path.txt');
    try {
      const st = await fs.promises.stat(pathFile);
      minOutputMtimeMs = st.mtimeMs;
    } catch {
      minOutputMtimeMs = 0;
    }

    let username: string | null = null;
    const userFile = path.join(dir, 'selected_user.txt');
    try {
      if (await this.fs.pathExists(userFile)) {
        const raw = await this.fs.readTextFile(userFile);
        const trimmed = (raw || '').trim();
        if (trimmed) username = trimmed;
      }
    } catch {
      username = null;
    }

    // Build a regex based on whether we have a username
    const basePattern = '^rmlint-output-';
    let pattern: RegExp;
    if (username) {
      const escapedUser = username.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      pattern = new RegExp(`${basePattern}${escapedUser}-.*\\.json$`);
    } else {
      pattern = /^rmlint-output-.*\.json$/;
    }

    // Wait for a candidate file to appear and become stable (size/mtime unchanged for stableForMs).
    let lastPath: string | null = null;
    let lastMtimeMs: number | null = null;
    let lastSize: number | null = null;
    let stableSince: number | null = null;

    // eslint-disable-next-line no-constant-condition
    while (true) {
      if (timeoutMs > 0 && Date.now() - startedAt > timeoutMs) return null;

      try {
        const entries = await fs.promises.readdir(dir, { withFileTypes: true });
        const candidates = entries.filter((e) => e.isFile() && pattern.test(e.name)).map((e) => path.join(dir, e.name));

        if (candidates.length > 0) {
          // Find the newest candidate by mtime (async, avoids statSync blocking the event loop)
          let newest: { file: string; mtimeMs: number } | null = null;
          for (const file of candidates) {
            try {
              const st = await fs.promises.stat(file);
              if (minOutputMtimeMs > 0 && st.mtimeMs < minOutputMtimeMs) continue;
              if (!newest || st.mtimeMs > newest.mtimeMs) newest = { file, mtimeMs: st.mtimeMs };
            } catch {
              // ignore transient stat errors
            }
          }

          if (newest?.file) {
            try {
              const st = await fs.promises.stat(newest.file);
              const same = lastPath === newest.file && lastMtimeMs === st.mtimeMs && lastSize === st.size;

              if (!same) {
                lastPath = newest.file;
                lastMtimeMs = st.mtimeMs;
                lastSize = st.size;
                stableSince = Date.now();
              } else if (stableSince && Date.now() - stableSince >= stableForMs) {
                // Only return non-empty files; empty files are likely still being written.
                if (st.size > 0) return newest.file;
              }
            } catch {
              // ignore and keep polling
            }
          }
        }
      } catch {
        // Likely state dir not created yet; keep polling.
      }

      await sleep(pollIntervalMs);
    }
  }
  async readRmlintEntries(): Promise<{ entries: Array<{ path: string; type: string; is_original?: boolean }> }> {
    const file = await this.findRmlintFile();
    if (!file) return { entries: [] };

    // The output file may appear before the writer finishes flushing the JSON.
    // Retry parsing briefly to avoid returning an empty list due to a transient parse error.
    for (let attempt = 0; attempt < 20; attempt += 1) {
      try {
        const text = await this.fs.readTextFile(file);
        const data = JSON.parse(text || 'null');
        const entries: Array<{ path: string; type: string; is_original?: boolean }> = [];
        if (Array.isArray(data)) {
          for (const it of data) {
            if (it && typeof it === 'object' && typeof it.type === 'string' && typeof it.path === 'string') {
              entries.push({ path: it.path, type: it.type, is_original: Boolean((it as any).is_original) });
            }
          }
        }
        return { entries };
      } catch {
        // wait and retry
        // eslint-disable-next-line no-await-in-loop
        await new Promise((r) => setTimeout(r, 500));
      }
    }

    return { entries: [] };
  }

  async writeSelectedOutput(selected: Array<{ path: string; type?: string; is_original?: boolean }>): Promise<{ ok: boolean; count: number }> {
    await this.fs.createDirectory(this.getStateDir());
    const file = path.join(this.getStateDir(), 'selected_output.json');
    await this.fs.writeTextFile(file, JSON.stringify(selected ?? [], null, 2));
    return { ok: true, count: (selected ?? []).length };
  }

  // ====== External USB helpers (file-based state) ======
  private async writeCommand(cmd: string) {
    const stateDir = this.getStateDir();
    await this.fs.createDirectory(stateDir);
    const cmdFile = path.join(stateDir, 'command.txt');
    await this.fs.writeTextFile(cmdFile, cmd);
    let mtimeMs = Date.now();
    try {
      const st = await fs.promises.stat(cmdFile);
      mtimeMs = st.mtimeMs;
    } catch {}
    return { cmdFile, mtimeMs };
  }

  /**
   * Persist the selected USB device to selected_usb.json without triggering mount/unmount.
   * Only a single device is stored; calling this again overwrites the previous selection.
   */
  async selectUsbDevice(device: string): Promise<{ ok: boolean; error?: string }> {
    const stateDir = this.getStateDir();
    await this.fs.createDirectory(stateDir);

    const usbList = path.join(stateDir, 'usb_list.json');
    let selected: any = { device };

    try {
      const text = await this.fs.readTextFile(usbList);
      const data = JSON.parse(text || 'null');
      const raw = data && typeof data === 'object' && Array.isArray((data as any).devices) ? (data as any).devices : [];
      const found = (raw as any[]).find((d) => d && typeof d === 'object' && d.device === device);
      if (found) selected = found;
    } catch {
      // Fallback to minimal payload with only device field.
    }

    await this.fs.writeTextFile(path.join(stateDir, 'selected_usb.json'), JSON.stringify(selected, null, 2));
    return { ok: true };
  }

  /**
   * Clear the USB selection while keeping a valid JSON structure.
   * This is used when the user toggles the Select button off.
   */
  async clearSelectedUsb(): Promise<{ ok: boolean }> {
    const stateDir = this.getStateDir();
    await this.fs.createDirectory(stateDir);
    await this.fs.writeTextFile(path.join(stateDir, 'selected_usb.json'), JSON.stringify({}, null, 2));
    return { ok: true };
  }

  /**
   * Persist the selected target app for the USB mount.
   * The shell scripts usb_mount.sh / usb_unmount.sh read selected_app.txt
   * and derive the mountpoint from it.
   */
  async setSelectedUsbApp(app: string): Promise<{ ok: boolean; error?: string }> {
    const normalized = app.trim().toLowerCase();
    const allowed = ['nextcloud', 'jellyfin', 'immich'];
    if (!allowed.includes(normalized)) {
      return { ok: false, error: 'Invalid app selection' };
    }

    const stateDir = this.getStateDir();
    await this.fs.createDirectory(stateDir);
    await this.fs.writeTextFile(path.join(stateDir, 'selected_app.txt'), normalized);
    return { ok: true };
  }

  /**
   * Read the last selected USB device and app from state files and
   * best-effort determine whether it is currently mounted.
   */
  async getSelectedUsb(): Promise<{ device: string | null; app: string | null; mounted: boolean }> {
    const stateDir = this.getStateDir();
    let device: string | null = null;
    let app: string | null = null;
    let mounted = false;

    // Read selected_usb.json
    try {
      const text = await this.fs.readTextFile(path.join(stateDir, 'selected_usb.json'));
      const data = JSON.parse(text || 'null');
      if (data && typeof data === 'object' && typeof (data as any).device === 'string') {
        const d = String((data as any).device).trim();
        if (d) device = d;
      }
    } catch {
      // ignore
    }

    // Read selected_app.txt
    try {
      const text = await this.fs.readTextFile(path.join(stateDir, 'selected_app.txt'));
      const trimmed = String(text || '').trim();
      if (trimmed) app = trimmed.toLowerCase();
    } catch {
      // ignore
    }

    if (device) {
      // Prefer usb_list.json if available to check mountpoint
      try {
        const text = await this.fs.readTextFile(path.join(stateDir, 'usb_list.json'));
        const data = JSON.parse(text || 'null');
        const raw = data && typeof data === 'object' && Array.isArray((data as any).devices) ? (data as any).devices : [];
        const found = (raw as any[]).find((d: any) => d && typeof d === 'object' && d.device === device);
        if (found && found.mountpoint) mounted = true;
      } catch {
        // ignore and fall back
      }

      if (!mounted) {
        // Fallback: mount_status.json latest operation
        try {
          const text = await this.fs.readTextFile(path.join(stateDir, 'mount_status.json'));
          const data = JSON.parse(text || 'null');
          if (data && typeof data === 'object' && String((data as any).device || '') === device) {
            const op = String((data as any).operation ?? '').toLowerCase();
            const status = String((data as any).status ?? '').toLowerCase();
            if (status === 'success' && op === 'mount') {
              mounted = true;
            }
          }
        } catch {
          // ignore
        }
      }
    }

    return { device, app, mounted };
  }

  private async readErrorStatusIfNewer(minMtimeMs: number): Promise<string | null> {
    const errFile = path.join(this.getStateDir(), 'error_status.json');
    try {
      const st = await fs.promises.stat(errFile);
      if (minMtimeMs > 0 && st.mtimeMs < minMtimeMs) return null;
      const text = await this.fs.readTextFile(errFile);
      const data = JSON.parse(text || 'null');
      const msg = data && typeof data === 'object' && typeof (data as any).error === 'string' ? String((data as any).error) : null;
      return msg || null;
    } catch {
      return null;
    }
  }

  private async waitForStableFile(
    filePath: string,
    minMtimeMs: number,
    opts?: { timeoutMs?: number; pollMs?: number; stableForMs?: number; timeoutError?: string },
  ) {
    const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

    const timeoutMs = Number(opts?.timeoutMs ?? process.env.USB_OUTPUT_WAIT_TIMEOUT_MS ?? 0);
    const pollMs = Number(opts?.pollMs ?? process.env.USB_OUTPUT_WAIT_POLL_MS ?? 500);
    const stableForMs = Number(opts?.stableForMs ?? process.env.USB_OUTPUT_STABLE_FOR_MS ?? 1000);

    const startedAt = Date.now();
    let lastMtimeMs: number | null = null;
    let lastSize: number | null = null;
    let stableSince: number | null = null;

    // eslint-disable-next-line no-constant-condition
    while (true) {
      if (timeoutMs > 0 && Date.now() - startedAt > timeoutMs) throw new Error(opts?.timeoutError ?? 'Timed out waiting for USB output');

      try {
        const st = await fs.promises.stat(filePath);
        if (minMtimeMs > 0 && st.mtimeMs < minMtimeMs) {
          // too old (stale)
        } else if (st.size > 0) {
          const same = lastMtimeMs === st.mtimeMs && lastSize === st.size;
          if (!same) {
            lastMtimeMs = st.mtimeMs;
            lastSize = st.size;
            stableSince = Date.now();
          } else if (stableSince && Date.now() - stableSince >= stableForMs) {
            return;
          }
        }
      } catch {
        // file doesn't exist yet
      }

      // eslint-disable-next-line no-await-in-loop
      await sleep(pollMs);
    }
  }

  async scanUsbDevices(): Promise<{
    devices: Array<{
      device: string;
      model: string | null;
      size: string | null;
      mountpoint: string | null;
      uuid: string | null;
      label: string | null;
    }>;
    error?: string;
  }> {
    const { mtimeMs } = await this.writeCommand('scan');

    const usbList = path.join(this.getStateDir(), 'usb_list.json');

    try {
      await this.waitForStableFile(usbList, mtimeMs);
    } catch (e: any) {
      const err = await this.readErrorStatusIfNewer(mtimeMs);
      return { devices: [], error: err || String(e) };
    }

    // If the script wrote an error, surface it.
    const err = await this.readErrorStatusIfNewer(mtimeMs);
    if (err) return { devices: [], error: err };

    try {
      const text = await this.fs.readTextFile(usbList);
      const data = JSON.parse(text || 'null');
      const raw = data && typeof data === 'object' && Array.isArray((data as any).devices) ? (data as any).devices : [];
      const devices = (raw as any[])
        .filter((d) => d && typeof d === 'object' && typeof d.device === 'string')
        .map((d) => ({
          device: String(d.device),
          model: d.model != null ? String(d.model) : null,
          size: d.size != null ? String(d.size) : null,
          mountpoint: d.mountpoint != null ? String(d.mountpoint) : null,
          uuid: d.uuid != null ? String(d.uuid) : null,
          label: d.label != null ? String(d.label) : null,
        }));
      return { devices };
    } catch {
      return { devices: [], error: 'Failed to parse usb_list.json' };
    }
  }

  async getScannedUsbDevices(): Promise<{
    devices: Array<{
      device: string;
      model: string | null;
      size: string | null;
      mountpoint: string | null;
      uuid: string | null;
      label: string | null;
    }>;
    error?: string;
  }> {
    const usbList = path.join(this.getStateDir(), 'usb_list.json');
    try {
      if (await this.fs.pathExists(usbList)) {
        const text = await this.fs.readTextFile(usbList);
        const data = JSON.parse(text || 'null');
        const raw = data && typeof data === 'object' && Array.isArray((data as any).devices) ? (data as any).devices : [];
        const devices = (raw as any[])
          .filter((d) => d && typeof d === 'object' && typeof d.device === 'string')
          .map((d) => ({
            device: String(d.device),
            model: d.model != null ? String(d.model) : null,
            size: d.size != null ? String(d.size) : null,
            mountpoint: d.mountpoint != null ? String(d.mountpoint) : null,
            uuid: d.uuid != null ? String(d.uuid) : null,
            label: d.label != null ? String(d.label) : null,
          }));
        return { devices };
      }
    } catch {
      return { devices: [], error: 'Failed to parse usb_list.json' };
    }
    return { devices: [] };
  }

  async mountUsbDevice(device: string): Promise<{ ok: boolean; error?: string }> {
    const stateDir = this.getStateDir();
    await this.fs.createDirectory(stateDir);
    const usbList = path.join(this.getStateDir(), 'usb_list.json');
    const text = await this.fs.readTextFile(usbList);
    const data = JSON.parse(text || 'null');
    const raw = data && typeof data === 'object' && Array.isArray((data as any).devices) ? (data as any).devices : [];
    const selectedDevice = (raw as any[]).find((d) => d && typeof d === 'object' && d.device === device);
    await this.fs.writeTextFile(path.join(stateDir, 'selected_usb.json'), JSON.stringify(selectedDevice || { device }, null, 2));

    const { mtimeMs } = await this.writeCommand('mount');
    const statusFile = path.join(stateDir, 'mount_status.json');

    try {
      const timeoutMsEnv = Number(process.env.USB_MOUNT_WAIT_TIMEOUT_MS ?? 0);
      await this.waitForStableFile(statusFile, mtimeMs, {
        timeoutMs: Number.isFinite(timeoutMsEnv) && timeoutMsEnv > 0 ? timeoutMsEnv : 0,
      });
    } catch (e: any) {
      const err = await this.readErrorStatusIfNewer(mtimeMs);
      return { ok: false, error: err || String(e) };
    }

    const err = await this.readErrorStatusIfNewer(mtimeMs);
    if (err) return { ok: false, error: err };

    try {
      const statusText = await this.fs.readTextFile(statusFile);
      const statusData = JSON.parse(statusText || 'null');
      const mnt = statusData && typeof statusData === 'object' ? statusData.mountpoint : null;
      if (mnt && (await this.fs.pathExists(usbList))) {
        const currentListText = await this.fs.readTextFile(usbList);
        const currentData = JSON.parse(currentListText || 'null');
        if (currentData && Array.isArray(currentData.devices)) {
          currentData.devices = currentData.devices.map((d: any) =>
            d && d.device === device ? { ...d, mountpoint: mnt } : d,
          );
          await this.fs.writeTextFile(usbList, JSON.stringify(currentData, null, 2));
        }
      }
    } catch {}

    return { ok: true };
  }

  async unmountUsbDevice(device: string): Promise<{ ok: boolean; error?: string }> {
    const stateDir = this.getStateDir();
    await this.fs.createDirectory(stateDir);
    await this.fs.writeTextFile(path.join(stateDir, 'selected_usb.json'), JSON.stringify({ device }, null, 2));

    const { mtimeMs } = await this.writeCommand('unmount');
    const statusFile = path.join(stateDir, 'mount_status.json');

    try {
      const timeoutMsEnv = Number(process.env.USB_UNMOUNT_WAIT_TIMEOUT_MS ?? 0);
      await this.waitForStableFile(statusFile, mtimeMs, {
        timeoutMs: Number.isFinite(timeoutMsEnv) && timeoutMsEnv > 0 ? timeoutMsEnv : 0,
      });
    } catch (e: any) {
      const err = await this.readErrorStatusIfNewer(mtimeMs);
      return { ok: false, error: err || String(e) };
    }

    const err = await this.readErrorStatusIfNewer(mtimeMs);
    if (err) return { ok: false, error: err };

    try {
      const usbList = path.join(stateDir, 'usb_list.json');
      if (await this.fs.pathExists(usbList)) {
        const currentListText = await this.fs.readTextFile(usbList);
        const currentData = JSON.parse(currentListText || 'null');
        if (currentData && Array.isArray(currentData.devices)) {
          currentData.devices = currentData.devices.map((d: any) =>
            d && d.device === device ? { ...d, mountpoint: null } : d,
          );
          await this.fs.writeTextFile(usbList, JSON.stringify(currentData, null, 2));
        }
      }
    } catch {}

    return { ok: true };
  }

  async mountBackupUsbDevice(device: string): Promise<{ ok: boolean; error?: string }> {
    const stateDir = this.getStateDir();
    await this.fs.createDirectory(stateDir);
    let selectedDevice: any = { device };
    try {
      const usbList = path.join(this.getStateDir(), 'usb_list.json');
      const text = await this.fs.readTextFile(usbList);
      const data = JSON.parse(text || 'null');
      const raw = data && typeof data === 'object' && Array.isArray((data as any).devices) ? (data as any).devices : [];
      const found = (raw as any[]).find((d) => d && typeof d === 'object' && d.device === device);
      if (found) selectedDevice = found;
    } catch {}

    await this.fs.writeTextFile(path.join(stateDir, 'selected_usb.json'), JSON.stringify(selectedDevice, null, 2));
    await this.fs.writeTextFile(path.join(stateDir, 'selected_app.txt'), 'backup');

    const { mtimeMs } = await this.writeCommand('mount-backup');
    const statusFile = path.join(stateDir, 'mount_status.json');

    try {
      const timeoutMsEnv = Number(process.env.USB_MOUNT_WAIT_TIMEOUT_MS ?? 0);
      await this.waitForStableFile(statusFile, mtimeMs, {
        timeoutMs: Number.isFinite(timeoutMsEnv) && timeoutMsEnv > 0 ? timeoutMsEnv : 0,
      });
    } catch (e: any) {
      const err = await this.readErrorStatusIfNewer(mtimeMs);
      return { ok: false, error: err || String(e) };
    }

    const err = await this.readErrorStatusIfNewer(mtimeMs);
    if (err) return { ok: false, error: err };

    try {
      const usbList = path.join(stateDir, 'usb_list.json');
      const statusText = await this.fs.readTextFile(statusFile);
      const statusData = JSON.parse(statusText || 'null');
      const mnt = statusData && typeof statusData === 'object' ? statusData.mountpoint : null;
      if (mnt && (await this.fs.pathExists(usbList))) {
        const currentListText = await this.fs.readTextFile(usbList);
        const currentData = JSON.parse(currentListText || 'null');
        if (currentData && Array.isArray(currentData.devices)) {
          currentData.devices = currentData.devices.map((d: any) =>
            d && d.device === device ? { ...d, mountpoint: mnt } : d,
          );
          await this.fs.writeTextFile(usbList, JSON.stringify(currentData, null, 2));
        }
      }
    } catch {}

    return { ok: true };
  }

  async startUsbCopy(): Promise<{ ok: boolean; error?: string }> {
    const stateDir = this.getStateDir();
    await this.fs.createDirectory(stateDir);
    await this.writeCommand('copy');
    return { ok: true };
  }

  async stopUsbCopy(): Promise<{ ok: boolean; error?: string }> {
    const stateDir = this.getStateDir();
    await this.fs.createDirectory(stateDir);
    await this.writeCommand('copy-stop');
    return { ok: true };
  }

  async getUsbCopyStatus(): Promise<any> {
    const statusFile = path.join(this.getStateDir(), 'copy_status.json');
    try {
      const text = await this.fs.readTextFile(statusFile);
      const data = JSON.parse(text || 'null');
      return data || { status: 'waiting', message: 'copy_status.json empty' };
    } catch {
      return { status: 'waiting', message: 'copy_status.json not found' };
    }
  }

  async removeAllSelected(): Promise<{ ok: boolean }> {
    await this.fs.createDirectory(this.getStateDir());

    // 1) Read current selection and copy to trash.json
    const selectedFile = path.join(this.getStateDir(), 'selected_output.json');
    const trashFile = path.join(this.getStateDir(), 'trash.json');
    try {
      let selectedArr: any[] = [];
      if (await this.fs.pathExists(selectedFile)) {
        const text = await this.fs.readTextFile(selectedFile);
        const data = JSON.parse(text || '[]');
        if (Array.isArray(data)) selectedArr = data;
      }
      await this.fs.writeTextFile(trashFile, JSON.stringify(selectedArr, null, 2));
    } catch {}

    // 2) Write delete command
    await this.fs.writeTextFile(path.join(this.getStateDir(), 'command.txt'), 'delete');

    // 3) Remove any *.processed files
    try {
      const dir = this.getStateDir();
      const entries = await fs.promises.readdir(dir, { withFileTypes: true });
      for (const e of entries) {
        if (e.isFile() && e.name.endsWith('.processed')) {
          try {
            await fs.promises.unlink(path.join(dir, e.name));
          } catch {}
        }
      }
    } catch {}

    // 4) Clear selection file
    await this.fs.writeTextFile(selectedFile, JSON.stringify([], null, 2));

    return { ok: true };
  }

  // ====== Drive Setup & ZFS Pool (file-based state) ======

  async scanDrives(): Promise<{
    timestamp?: string;
    devices: Array<{
      name: string;
      device: string;
      size: string;
      sizeBytes?: number | null;
      type: string;
      model?: string | null;
      serial?: string | null;
      rota?: boolean;
      mountpoint?: string | null;
    }>;
    error?: string;
  }> {
    const { mtimeMs } = await this.writeCommand('drive-scan');
    const driveListFile = path.join(this.getStateDir(), 'drive_list.json');

    try {
      await this.waitForStableFile(driveListFile, mtimeMs, {
        timeoutMs: 30000,
        pollMs: 500,
        stableForMs: 1000,
        timeoutError: 'Timed out waiting for drive scan output',
      });
    } catch (e: any) {
      const err = await this.readErrorStatusIfNewer(mtimeMs);
      return { devices: [], error: err || String(e?.message || e) };
    }

    const err = await this.readErrorStatusIfNewer(mtimeMs);
    if (err) return { devices: [], error: err };

    try {
      const text = await this.fs.readTextFile(driveListFile);
      const data = JSON.parse(text || 'null');
      const raw = data && typeof data === 'object' && Array.isArray((data as any).devices) ? (data as any).devices : [];
      return {
        timestamp: data?.timestamp,
        devices: raw,
      };
    } catch {
      return { devices: [], error: 'Failed to parse drive_list.json' };
    }
  }

  async getScannedDrives(): Promise<{
    timestamp?: string;
    devices: Array<{
      name: string;
      device: string;
      size: string;
      sizeBytes?: number | null;
      type: string;
      model?: string | null;
      serial?: string | null;
      rota?: boolean;
      mountpoint?: string | null;
    }>;
    error?: string;
  }> {
    const driveListFile = path.join(this.getStateDir(), 'drive_list.json');
    try {
      if (await this.fs.pathExists(driveListFile)) {
        const text = await this.fs.readTextFile(driveListFile);
        const data = JSON.parse(text || 'null');
        const raw = data && typeof data === 'object' && Array.isArray((data as any).devices) ? (data as any).devices : [];
        return {
          timestamp: data?.timestamp,
          devices: raw,
        };
      }
    } catch {}
    return { devices: [] };
  }

  async createZpool(params: {
    poolName?: string;
    mountpoint?: string;
    raidType: string;
    drives: string[];
  }): Promise<{
    ok: boolean;
    status: string;
    message?: string;
    error?: string;
    poolName?: string;
    mountpoint?: string;
    appDataPath?: string;
    raidType?: string;
    drives?: string[];
  }> {
    const poolName = (params.poolName || 'mypool').trim();
    const mountpoint = (params.mountpoint || '/mnt/storage').trim();
    const raidType = (params.raidType || 'stripe').trim().toLowerCase();
    const drives = Array.isArray(params.drives) ? params.drives : [];

    if (drives.length === 0) {
      return { ok: false, status: 'error', error: 'At least one drive must be selected for pool creation.' };
    }

    const driveCount = drives.length;
    if (raidType === 'mirror' && driveCount < 2) {
      return { ok: false, status: 'error', error: `Mirror requires at least 2 drives (selected: ${driveCount}).` };
    }
    if (raidType === 'raidz1' && driveCount < 3) {
      return { ok: false, status: 'error', error: `RAIDZ1 requires at least 3 drives (selected: ${driveCount}).` };
    }
    if (raidType === 'raidz2' && driveCount < 4) {
      return { ok: false, status: 'error', error: `RAIDZ2 requires at least 4 drives (selected: ${driveCount}).` };
    }
    if (raidType === 'raidz3' && driveCount < 5) {
      return { ok: false, status: 'error', error: `RAIDZ3 requires at least 5 drives (selected: ${driveCount}).` };
    }

    const stateDir = this.getStateDir();
    await this.fs.createDirectory(stateDir);

    const configPayload = {
      poolName,
      mountpoint,
      raidType,
      drives,
    };

    const configFile = path.join(stateDir, 'zpool_create.json');
    await this.fs.writeTextFile(configFile, JSON.stringify(configPayload, null, 2));

    const { mtimeMs } = await this.writeCommand('zpool-create');
    const statusFile = path.join(stateDir, 'zpool_create_status.json');

    try {
      await this.waitForStableFile(statusFile, mtimeMs, {
        timeoutMs: 60000,
        pollMs: 1000,
        stableForMs: 1500,
        timeoutError: 'Timed out waiting for ZFS pool creation on host',
      });
    } catch (e: any) {
      const err = await this.readErrorStatusIfNewer(mtimeMs);
      return { ok: false, status: 'error', error: err || String(e?.message || e) || 'Timed out waiting for ZFS pool creation on host' };
    }

    const err = await this.readErrorStatusIfNewer(mtimeMs);
    if (err) return { ok: false, status: 'error', error: err };

    try {
      const text = await this.fs.readTextFile(statusFile);
      const data = JSON.parse(text || 'null');
      if (data && typeof data === 'object') {
        if (data.status === 'success' || data.ok === true) {
          // Update app-data path setting to /mnt/storage/smritimegh automatically
          const targetAppDataPath = '/mnt/storage/smritimegh';
          try {
            await this.config.setUserSettings({ appDataPath: targetAppDataPath });
          } catch (updateErr) {
            // Fallback: update state/settings.json directly
            try {
              const settingsPath = path.join(stateDir, 'settings.json');
              let currentSettings: any = {};
              if (await this.fs.pathExists(settingsPath)) {
                const sRaw = await this.fs.readTextFile(settingsPath);
                currentSettings = JSON.parse(sRaw || '{}');
              }
              currentSettings.appDataPath = targetAppDataPath;
              await this.fs.writeTextFile(settingsPath, JSON.stringify(currentSettings, null, 2));
            } catch {}
          }

          // Update process.env and .env if present
          try {
            process.env.RUNTIPI_APP_DATA_PATH = targetAppDataPath;
            const envPath = path.join(this.config.getConfig()?.directories?.dataDir || '/data', '.env');
            if (await this.fs.pathExists(envPath)) {
              let envContent = (await this.fs.readTextFile(envPath)) || '';
              if (envContent.includes('RUNTIPI_APP_DATA_PATH=')) {
                envContent = envContent.replace(/^RUNTIPI_APP_DATA_PATH=.*$/m, `RUNTIPI_APP_DATA_PATH=${targetAppDataPath}`);
              } else {
                envContent += `\r\nRUNTIPI_APP_DATA_PATH=${targetAppDataPath}\r\n`;
              }
              await this.fs.writeTextFile(envPath, envContent);
            }
          } catch {}

          return {
            ok: true,
            status: 'success',
            message: `ZFS pool '${poolName}' created at '${mountpoint}'. App data path updated to '${targetAppDataPath}'.`,
            poolName,
            mountpoint,
            appDataPath: targetAppDataPath,
            raidType,
            drives,
          };
        }
        return {
          ok: false,
          status: 'error',
          error: data.error || 'ZFS pool creation failed on host.',
        };
      }
    } catch {
      return { ok: false, status: 'error', error: 'Failed to read zpool_create_status.json' };
    }

    return { ok: false, status: 'error', error: 'Unknown response from pool creation handler' };
  }

  async getZpoolStatus(): Promise<{
    poolName?: string;
    mountpoint?: string;
    health?: string;
    size?: number;
    alloc?: number;
    free?: number;
    percentUsed?: number;
    appDataPath?: string;
    exists: boolean;
    error?: string;
    layout?: string;
    drives?: any[];
  }> {
    const stateDir = this.getStateDir();
    const conf = this.config.getConfig();
    const appDataPath = conf?.userSettings?.appDataPath || '';

    // 1. Check pool-state.json from host setup agent or local state
    let setupMeta: any = null;
    const poolStateCandidates = [
      path.join(stateDir, 'pool-state.json'),
      '/var/lib/smritimegh-setup/pool-state.json',
    ];
    for (const candidate of poolStateCandidates) {
      try {
        if (await this.fs.pathExists(candidate)) {
          const txt = await this.fs.readTextFile(candidate);
          const meta = JSON.parse(txt || 'null');
          if (meta && typeof meta === 'object') {
            setupMeta = meta;
            break;
          }
        }
      } catch {}
    }

    // 2. Check system_status from multiple potential state directories
    const candidates = [
      path.join(stateDir, 'system_status'),
      path.join(stateDir, 'system_status.tmp'),
      '/opt/smritimegh/state/system_status',
      '/mnt/storage/smritimegh/state/system_status',
    ];
    let parsed: any = null;

    for (const c of candidates) {
      try {
        if (await this.fs.pathExists(c)) {
          const txt = await this.fs.readTextFile(c);
          parsed = JSON.parse(txt || 'null');
          if (parsed && typeof parsed === 'object') break;
        }
      } catch {}
    }

    if (parsed && typeof parsed === 'object') {
      const pools: any[] = Array.isArray(parsed.pools) ? parsed.pools : [];
      const targetName = (setupMeta?.pool_name || setupMeta?.poolName || 'mypool').toLowerCase();
      // Filter out invalid/dummy pool entries (such as "no" from "no pools available" stderr in shell output)
      const validPools = pools.filter((p) => p?.name && String(p.name).toLowerCase() !== 'no' && p.health);
      const matchedPool = validPools.find((p) => String(p.name).toLowerCase() === targetName) || (validPools.length > 0 ? validPools[0] : null);

      if (matchedPool) {
        return {
          poolName: matchedPool.name || setupMeta?.pool_name || setupMeta?.poolName || 'mypool',
          mountpoint: setupMeta?.mountpoint || '/mnt/storage',
          health: matchedPool.health || setupMeta?.health || 'ONLINE',
          size: Number(matchedPool.size ?? parsed.totalSize ?? 0),
          alloc: Number(matchedPool.alloc ?? parsed.totalAlloc ?? 0),
          free: Number(matchedPool.free ?? parsed.totalFree ?? 0),
          percentUsed: Number(matchedPool.cap ?? parsed.percentUsed ?? 0),
          layout: setupMeta?.layout || matchedPool.layout || undefined,
          drives: setupMeta?.expected_drives || matchedPool.drives || undefined,
          appDataPath: appDataPath || setupMeta?.mountpoint || '/mnt/storage/smritimegh',
          exists: true,
        };
      }
    }

    // 3. Fallback: pool-state.json exists from setup agent
    if (setupMeta && typeof setupMeta === 'object' && (setupMeta.pool_name || setupMeta.poolName)) {
      return {
        poolName: setupMeta.pool_name || setupMeta.poolName || 'smritimegh',
        mountpoint: setupMeta.mountpoint || '/mnt/storage',
        health: setupMeta.health || 'ONLINE',
        layout: setupMeta.layout,
        drives: setupMeta.expected_drives,
        appDataPath: appDataPath || setupMeta.mountpoint || '/mnt/storage/smritimegh',
        exists: true,
      };
    }

    // 4. Fallback: Check zpool_create_status.json
    try {
      const createStatusFile = path.join(stateDir, 'zpool_create_status.json');
      if (await this.fs.pathExists(createStatusFile)) {
        const txt = await this.fs.readTextFile(createStatusFile);
        const data = JSON.parse(txt || 'null');
        if (data && (data.status === 'success' || data.ok === true)) {
          return {
            poolName: data.poolName || 'mypool',
            mountpoint: data.mountpoint || '/mnt/storage',
            health: 'ONLINE',
            layout: data.raidType,
            drives: data.drives,
            appDataPath: appDataPath || '/mnt/storage/smritimegh',
            exists: true,
          };
        }
      }
    } catch {}

    return {
      exists: false,
      appDataPath,
    };
  }

  // ===== Setup Mode Methods =====
  async getSetupStatus(): Promise<{ setup: boolean; message?: string }> {
    const stateDir = this.getStateDir();
    const candidateFiles = [
      path.join(stateDir, 'boot-config.json'),
      '/var/lib/smritimegh-setup/boot-config.json',
    ];

    for (const file of candidateFiles) {
      try {
        if (await this.fs.pathExists(file)) {
          const txt = await this.fs.readTextFile(file);
          const data = JSON.parse(txt || '{}');
          if (typeof data?.setup === 'boolean') {
            return { setup: data.setup };
          }
        }
      } catch {}
    }

    return { setup: false };
  }

  async triggerSetup(targetSetup?: boolean): Promise<{ setup: boolean; message?: string }> {
    const stateDir = this.getStateDir();
    await this.fs.createDirectory(stateDir);

    let nextSetup = targetSetup;
    if (typeof nextSetup !== 'boolean') {
      const current = await this.getSetupStatus();
      nextSetup = !current.setup;
    }

    // Persist to local state boot-config.json as well so UI sees the change immediately
    try {
      const localFile = path.join(stateDir, 'boot-config.json');
      let data: any = { schema_version: 1, setup: nextSetup, generation: 1 };
      if (await this.fs.pathExists(localFile)) {
        const txt = await this.fs.readTextFile(localFile);
        data = JSON.parse(txt || '{}');
        data.setup = nextSetup;
        data.generation = (Number(data.generation) || 1) + 1;
      }
      data.updated_at = new Date().toISOString();
      await this.fs.writeTextFile(localFile, JSON.stringify(data, null, 2));
    } catch {}

    // When from UI user click save it will write setup in command.txt file
    await this.writeCommand('setup');

    return {
      setup: nextSetup,
      message: 'Setup command written. System reboot initiated.',
    };
  }
}
