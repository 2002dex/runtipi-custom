import React, { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/Dialog';
import { useAuthenticatedFetch } from '@/lib/hooks/use-authenticated-fetch';
import toast from 'react-hot-toast';
import {
  IconAlertTriangle,
  IconCheck,
  IconDatabase,
  IconDeviceFloppy,
  IconDisc,
  IconFolder,
  IconInfoCircle,
  IconRefresh,
  IconServer,
} from '@tabler/icons-react';

export interface DriveDevice {
  name: string;
  device: string;
  size: string;
  sizeBytes?: number | string | null;
  type: string; // 'NVMe' | 'HDD' | 'SSD'
  model?: string | null;
  serial?: string | null;
  rota?: boolean | number | string | null;
  mountpoint?: string | null;
}

export interface ZpoolStatus {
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
}

interface RaidOption {
  value: string;
  label: string;
  minDrives: number;
  description: string;
  faultTolerance: string;
  recommendedFor?: number[];
}

const ALL_RAID_OPTIONS: RaidOption[] = [
  {
    value: 'stripe',
    label: 'Stripe (RAID 0)',
    minDrives: 1,
    description: 'Data is striped across all drives without parity. Maximum performance and 100% capacity.',
    faultTolerance: 'No fault tolerance (loss of any drive results in total data loss)',
  },
  {
    value: 'mirror',
    label: 'Mirror (RAID 1)',
    minDrives: 2,
    description: 'Data is mirrored identically across drives. High reliability and fast reads.',
    faultTolerance: 'Survives 1 drive failure (or N-1 for multi-way mirror)',
    recommendedFor: [2],
  },
  {
    value: 'raidz1',
    label: 'RAID-Z1 (RAID 5 equivalent)',
    minDrives: 3,
    description: 'Single parity block distribution. Balances capacity, performance, and redundancy.',
    faultTolerance: 'Survives 1 drive failure',
    recommendedFor: [3],
  },
  {
    value: 'raidz2',
    label: 'RAID-Z2 (RAID 6 equivalent)',
    minDrives: 4,
    description: 'Double parity block distribution. Enhanced protection against simultaneous drive failures.',
    faultTolerance: 'Survives 2 drive failures',
    recommendedFor: [4, 5, 6],
  },
  {
    value: 'raidz3',
    label: 'RAID-Z3 (Triple parity)',
    minDrives: 5,
    description: 'Triple parity block distribution for ultra-high redundancy arrays.',
    faultTolerance: 'Survives 3 drive failures',
  },
];

function formatBytes(bytes?: number | string | null): string {
  if (bytes === undefined || bytes === null || bytes === '') return '-';
  const num = Number(bytes);
  if (isNaN(num)) return String(bytes);
  if (num <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'];
  const i = Math.floor(Math.log(num) / Math.log(1024));
  const val = num / Math.pow(1024, i);
  return `${val.toFixed(val >= 100 || i < 2 ? 0 : 1)} ${units[i] || 'B'}`;
}

export function DriveSetupTab() {
  const { t } = useTranslation();
  const authenticatedFetch = useAuthenticatedFetch();

  // State
  const [drives, setDrives] = useState<DriveDevice[]>([]);
  const [selectedDevicePaths, setSelectedDevicePaths] = useState<string[]>([]);
  const [selectedRaidType, setSelectedRaidType] = useState<string>('');
  const [scanning, setScanning] = useState<boolean>(false);
  const [creating, setCreating] = useState<boolean>(false);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [loadingInitial, setLoadingInitial] = useState<boolean>(true);
  const [poolStatus, setPoolStatus] = useState<ZpoolStatus | null>(null);
  const [confirmModalOpen, setConfirmModalOpen] = useState<boolean>(false);
  const [error, setError] = useState<string>('');
  const [successMessage, setSuccessMessage] = useState<string>('');
  const [lastScanTime, setLastScanTime] = useState<string>('');

  // Fetch pool status and cached drives
  const loadPoolStatus = async (isManualRefresh = false) => {
    if (isManualRefresh) setRefreshing(true);
    try {
      const statusRes = await authenticatedFetch('/api/config/zpool/status');
      if (statusRes.ok) {
        const statusData: ZpoolStatus = await statusRes.json();
        setPoolStatus(statusData);
        if (isManualRefresh) {
          toast.success(t('COMMON_SUCCESS', 'Pool status refreshed successfully'));
        }
      }
    } catch {
      if (isManualRefresh) {
        toast.error(t('COMMON_ERROR', 'Failed to refresh pool status'));
      }
    } finally {
      if (isManualRefresh) setRefreshing(false);
      setLoadingInitial(false);
    }
  };

  useEffect(() => {
    const loadInitialData = async () => {
      try {
        await loadPoolStatus(false);

        // Get any previously scanned drives if pool does not exist
        const listRes = await authenticatedFetch('/api/config/drives/list');
        if (listRes.ok) {
          const listData = await listRes.json();
          if (Array.isArray(listData?.devices) && listData.devices.length > 0) {
            setDrives(listData.devices);
            if (listData.timestamp) {
              setLastScanTime(listData.timestamp);
            }
          }
        }
      } catch {
        // ignore initial background load error
      } finally {
        setLoadingInitial(false);
      }
    };

    void loadInitialData();
  }, [authenticatedFetch]);

  // Trigger host drive scan
  const handleScanDrives = async () => {
    setScanning(true);
    setError('');
    setSuccessMessage('');
    try {
      const res = await authenticatedFetch('/api/config/drives/scan', { method: 'POST' });
      const data = await res.json();
      if (!res.ok || data?.error) {
        throw new Error(data?.error || data?.message || `Scan failed: ${res.status}`);
      }

      const scannedList: DriveDevice[] = Array.isArray(data?.devices) ? data.devices : [];
      setDrives(scannedList);
      if (data.timestamp) {
        setLastScanTime(data.timestamp);
      }

      // Preserve previously selected devices that are still present
      setSelectedDevicePaths((prev) => prev.filter((p) => scannedList.some((d) => d.device === p)));

      toast.success(
        t('DRIVE_SETUP_SCAN_SUCCESS', 'Found {{count}} eligible drive(s)', {
          count: scannedList.length,
        }),
      );
    } catch (err: any) {
      const msg = err?.message || 'Drive enumeration failed';
      setError(msg);
      toast.error(msg);
    } finally {
      setScanning(false);
    }
  };

  // Toggle single drive selection
  const handleSelectDrive = (devicePath: string) => {
    setSelectedDevicePaths((prev) => {
      const exists = prev.includes(devicePath);
      const next = exists ? prev.filter((p) => p !== devicePath) : [...prev, devicePath];

      // Auto-adjust selected RAID type if current selection no longer satisfies minDrives
      const nextCount = next.length;
      if (selectedRaidType) {
        const currentOpt = ALL_RAID_OPTIONS.find((o) => o.value === selectedRaidType);
        if (currentOpt && nextCount < currentOpt.minDrives) {
          setSelectedRaidType('');
        }
      }

      // Automatically select recommended RAID type if none is selected
      const recommended = ALL_RAID_OPTIONS.find((o) => o.recommendedFor?.includes(nextCount));
      if (recommended) {
        setSelectedRaidType(recommended.value);
      } else if (nextCount === 1) {
        setSelectedRaidType('stripe');
      }

      return next;
    });
  };

  // Toggle select all drives
  const handleSelectAllDrives = () => {
    if (selectedDevicePaths.length === drives.length) {
      setSelectedDevicePaths([]);
      setSelectedRaidType('');
    } else {
      const allPaths = drives.map((d) => d.device);
      setSelectedDevicePaths(allPaths);
      const recommended = ALL_RAID_OPTIONS.find((o) => o.recommendedFor?.includes(allPaths.length));
      if (recommended) {
        setSelectedRaidType(recommended.value);
      } else if (allPaths.length === 1) {
        setSelectedRaidType('stripe');
      }
    }
  };

  // Selected drives objects
  const selectedDrives = useMemo(() => {
    return drives.filter((d) => selectedDevicePaths.includes(d.device));
  }, [drives, selectedDevicePaths]);

  // Usable Capacity Estimation
  const estimatedCapacity = useMemo(() => {
    if (selectedDrives.length === 0 || !selectedRaidType) return null;

    // Parse bytes
    const sizes = selectedDrives
      .map((d) => {
        if (typeof d.sizeBytes === 'number') return d.sizeBytes;
        if (typeof d.sizeBytes === 'string' && /^\d+$/.test(d.sizeBytes)) return parseInt(d.sizeBytes, 10);
        return 0;
      })
      .filter((s) => s > 0);

    if (sizes.length === 0) return null;

    const minSize = Math.min(...sizes);
    const n = selectedDrives.length;

    let usableBytes = 0;
    switch (selectedRaidType) {
      case 'stripe':
        usableBytes = sizes.reduce((acc, curr) => acc + curr, 0);
        break;
      case 'mirror':
        usableBytes = minSize; // 1-way mirror of N drives
        break;
      case 'raidz1':
        usableBytes = n >= 3 ? (n - 1) * minSize : 0;
        break;
      case 'raidz2':
        usableBytes = n >= 4 ? (n - 2) * minSize : 0;
        break;
      case 'raidz3':
        usableBytes = n >= 5 ? (n - 3) * minSize : 0;
        break;
      default:
        usableBytes = 0;
    }

    if (usableBytes <= 0) return null;

    // Format human-readable string
    const units = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'];
    let b = usableBytes;
    let u = 0;
    while (b >= 1024 && u < units.length - 1) {
      b /= 1024;
      u++;
    }
    return `${b.toFixed(1)} ${units[u]}`;
  }, [selectedDrives, selectedRaidType]);

  // Handle pool creation submission
  const handleConfirmCreate = async () => {
    if (selectedDrives.length === 0 || !selectedRaidType) return;

    setCreating(true);
    setError('');
    setSuccessMessage('');
    try {
      const payload = {
        poolName: 'mypool',
        mountpoint: '/mnt/storage',
        raidType: selectedRaidType,
        drives: selectedDrives.map((d) => d.device),
      };

      const res = await authenticatedFetch('/api/config/zpool/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      if (!res.ok || data?.ok === false) {
        throw new Error(data?.error || data?.message || 'ZFS pool creation failed on host.');
      }

      setConfirmModalOpen(false);
      const succMsg =
        data?.message ||
        t(
          'DRIVE_SETUP_SUCCESS_DESC',
          'ZFS pool "mypool" created successfully at /mnt/storage. Existing app data migrated. Smritimegh is restarting...',
        );
      setSuccessMessage(succMsg);
      toast.success(succMsg, { duration: 8000 });

      // Refresh pool status after creation
      setTimeout(() => {
        void loadPoolStatus(false);
      }, 3000);
    } catch (err: any) {
      const msg = err?.message || 'Failed to create ZFS pool';
      setError(msg);
      toast.error(msg);
    } finally {
      setCreating(false);
    }
  };

  // -------------------------------------------------------------
  // Initial Loading Skeleton
  // -------------------------------------------------------------
  if (loadingInitial) {
    return (
      <div className="card p-4">
        <div className="d-flex align-items-center gap-3">
          <div className="spinner-border text-primary" role="status">
            <span className="visually-hidden">Loading...</span>
          </div>
          <span className="text-secondary">{t('APP_ACTION_LOADING', 'Loading storage status...')}</span>
        </div>
      </div>
    );
  }

  // -------------------------------------------------------------
  // VIEW A: Active ZFS Storage Pool Dashboard (Read-Only)
  // Displayed if zpool is already setup (via smritimegh-setup or drive setup)
  // -------------------------------------------------------------
  if (poolStatus?.exists) {
    const health = (poolStatus.health || 'ONLINE').toUpperCase();
    const isHealthy = health === 'ONLINE';
    const isDegraded = health === 'DEGRADED';
    const isFaulted = health === 'FAULTED';

    const percentUsed = typeof poolStatus.percentUsed === 'number' ? poolStatus.percentUsed : 0;
    const sizeBytes = poolStatus.size || 0;
    const allocBytes = poolStatus.alloc || 0;
    const freeBytes = poolStatus.free || (sizeBytes > allocBytes ? sizeBytes - allocBytes : 0);

    const progressColor = percentUsed > 85 ? 'bg-danger' : percentUsed > 70 ? 'bg-warning' : 'bg-success';

    return (
      <div className="d-flex flex-column gap-4">
        {/* Header with Title and Refresh Action */}
        <div className="card p-4">
          <div className="d-flex flex-wrap align-items-center justify-content-between gap-3">
            <div className="d-flex align-items-center gap-3">
              <div className="p-3 bg-primary-subtle text-primary rounded-3 d-flex align-items-center justify-content-center">
                <IconServer size={32} />
              </div>
              <div>
                <div className="d-flex align-items-center gap-2">
                  <h3 className="mb-0 text-body">
                    {t('DRIVE_SETUP_ACTIVE_POOL_TITLE', 'Active ZFS Storage Pool')}
                  </h3>
                  {isHealthy ? (
                    <span className="badge bg-success-subtle text-success py-1 px-2 d-inline-flex align-items-center gap-1">
                      <IconCheck size={14} />
                      {t('DRIVE_SETUP_HEALTH_ONLINE', 'Healthy (ONLINE)')}
                    </span>
                  ) : isDegraded ? (
                    <span className="badge bg-warning-subtle text-warning py-1 px-2 d-inline-flex align-items-center gap-1">
                      <IconAlertTriangle size={14} />
                      {t('DRIVE_SETUP_HEALTH_DEGRADED', 'Degraded')}
                    </span>
                  ) : isFaulted ? (
                    <span className="badge bg-danger-subtle text-danger py-1 px-2 d-inline-flex align-items-center gap-1">
                      <IconAlertTriangle size={14} />
                      {t('DRIVE_SETUP_HEALTH_FAULTED', 'Faulted')}
                    </span>
                  ) : (
                    <span className="badge bg-secondary py-1 px-2">{health}</span>
                  )}
                </div>
                <p className="text-secondary small mb-0 mt-1">
                  {t(
                    'DRIVE_SETUP_ACTIVE_POOL_DESC',
                    'Your primary ZFS storage pool is active, healthy, and managing system storage.',
                  )}
                </p>
              </div>
            </div>

            <Button
              intent="default"
              size="sm"
              onClick={() => loadPoolStatus(true)}
              disabled={refreshing}
            >
              <IconRefresh size={16} className={`me-1 ${refreshing ? 'animate-spin' : ''}`} />
              {refreshing ? t('APP_ACTION_LOADING', 'Refreshing...') : t('DRIVE_SETUP_REFRESH_STATUS', 'Refresh Status')}
            </Button>
          </div>
        </div>

        {/* Read-only Context Alert */}
        <div className="alert alert-info py-2 px-3 mb-0 d-flex align-items-center gap-2" role="alert">
          <IconInfoCircle size={20} className="text-info flex-shrink-0" />
          <div className="small">
            {t(
              'DRIVE_SETUP_READONLY_NOTICE',
              'Storage was configured during initial system setup. This page provides drive setup only if pool creation was skipped during the initial wizard. Your pool is currently active and healthy.',
            )}
          </div>
        </div>

        {/* 4 Stat Cards */}
        <div className="row g-3">
          {/* Storage Used */}
          <div className="col-12 col-sm-6 col-lg-3">
            <div className="card p-3 h-100">
              <div className="text-secondary small text-uppercase fw-semibold mb-1">
                {t('DRIVE_SETUP_STORAGE_USED', 'Storage Used')}
              </div>
              <div className="fs-3 fw-bold text-body">
                {formatBytes(allocBytes)}
              </div>
              <div className="mt-2">
                <span className={`badge ${percentUsed > 85 ? 'bg-danger-subtle text-danger' : 'bg-primary-subtle text-primary'} small`}>
                  {percentUsed}% {t('DRIVE_SETUP_CAPACITY_USED', 'used')}
                </span>
              </div>
            </div>
          </div>

          {/* Free Space */}
          <div className="col-12 col-sm-6 col-lg-3">
            <div className="card p-3 h-100">
              <div className="text-secondary small text-uppercase fw-semibold mb-1">
                {t('DRIVE_SETUP_STORAGE_FREE', 'Free Space')}
              </div>
              <div className="fs-3 fw-bold text-body">
                {formatBytes(freeBytes)}
              </div>
              <div className="text-secondary small mt-2">
                {Math.max(0, 100 - percentUsed)}% {t('DRIVE_SETUP_CAPACITY_AVAILABLE', 'available')}
              </div>
            </div>
          </div>

          {/* Total Capacity */}
          <div className="col-12 col-sm-6 col-lg-3">
            <div className="card p-3 h-100">
              <div className="text-secondary small text-uppercase fw-semibold mb-1">
                {t('DRIVE_SETUP_STORAGE_TOTAL', 'Total Capacity')}
              </div>
              <div className="fs-3 fw-bold text-body">
                {formatBytes(sizeBytes)}
              </div>
              <div className="text-secondary small mt-2">
                {poolStatus.layout ? (
                  <span className="badge bg-secondary-subtle text-body text-uppercase">
                    {poolStatus.layout}
                  </span>
                ) : (
                  <span>ZFS Pool</span>
                )}
              </div>
            </div>
          </div>

          {/* Pool Details */}
          <div className="col-12 col-sm-6 col-lg-3">
            <div className="card p-3 h-100">
              <div className="text-secondary small text-uppercase fw-semibold mb-1">
                {t('DRIVE_SETUP_POOL_NAME', 'Pool Name')}
              </div>
              <div className="fs-4 fw-bold text-body font-monospace">
                {poolStatus.poolName || 'sm-pool'}
              </div>
              <div className="text-secondary small mt-2 font-monospace">
                {poolStatus.mountpoint || '/mnt/storage'}
              </div>
            </div>
          </div>
        </div>

        {/* Visual Storage Capacity Bar */}
        <div className="card p-4">
          <div className="d-flex justify-content-between align-items-center mb-2 small">
            <span className="fw-semibold text-body">
              {t('DRIVE_SETUP_STORAGE_UTILIZATION', 'Storage Capacity Utilization')}
            </span>
            <span className="text-secondary">
              {formatBytes(allocBytes)} / {formatBytes(sizeBytes)} ({percentUsed}%)
            </span>
          </div>
          <div className="progress" style={{ height: '14px' }}>
            <div
              className={`progress-bar ${progressColor}`}
              role="progressbar"
              style={{ width: `${Math.min(100, Math.max(0, percentUsed))}%` }}
              aria-valuenow={percentUsed}
              aria-valuemin={0}
              aria-valuemax={100}
            />
          </div>
          <div className="d-flex justify-content-between align-items-center mt-2 small text-secondary">
            <span>0%</span>
            <span>50%</span>
            <span>100%</span>
          </div>
        </div>

        {/* Storage Details & Paths */}
        <div className="card p-4">
          <h4 className="mb-3 text-body d-flex align-items-center gap-2">
            <IconFolder size={20} className="text-primary" />
            {t('DRIVE_SETUP_STORAGE_PATHS', 'Storage Configuration & Paths')}
          </h4>

          <div className="table-responsive">
            <table className="table table-vcenter card-table">
              <tbody>
                <tr>
                  <td className="text-secondary small" style={{ width: '220px' }}>
                    {t('DRIVE_SETUP_POOL_NAME_LABEL', 'Pool Name')}
                  </td>
                  <td className="fw-semibold text-body font-monospace">
                    {poolStatus.poolName || 'sm-pool'}
                  </td>
                </tr>
                <tr>
                  <td className="text-secondary small">
                    {t('DRIVE_SETUP_MOUNTPOINT_LABEL', 'Pool Mountpoint')}
                  </td>
                  <td>
                    <code className="text-body font-monospace bg-body-secondary px-2 py-1 rounded">
                      {poolStatus.mountpoint || '/mnt/storage'}
                    </code>
                  </td>
                </tr>
                <tr>
                  <td className="text-secondary small">
                    {t('DRIVE_SETUP_APP_DATA_LABEL', 'Application Data Path')}
                  </td>
                  <td>
                    <code className="text-body font-monospace bg-body-secondary px-2 py-1 rounded">
                      {poolStatus.appDataPath || '/mnt/storage/smritimegh'}
                    </code>
                  </td>
                </tr>
                {poolStatus.layout && (
                  <tr>
                    <td className="text-secondary small">
                      {t('DRIVE_SETUP_RAID_LAYOUT_LABEL', 'RAID Layout')}
                    </td>
                    <td className="text-body text-uppercase fw-semibold">
                      {poolStatus.layout}
                    </td>
                  </tr>
                )}
                <tr>
                  <td className="text-secondary small">
                    {t('DRIVE_SETUP_STATUS_LABEL', 'Pool Health State')}
                  </td>
                  <td>
                    <span className={`badge ${isHealthy ? 'bg-success-subtle text-success' : 'bg-warning-subtle text-warning'}`}>
                      {health}
                    </span>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        {/* Member Drives Table (if metadata provides drive items) */}
        {Array.isArray(poolStatus.drives) && poolStatus.drives.length > 0 && (
          <div className="card p-4">
            <h4 className="mb-3 text-body d-flex align-items-center gap-2">
              <IconDisc size={20} className="text-primary" />
              {t('DRIVE_SETUP_MEMBER_DRIVES', 'Pool Member Drives')} ({poolStatus.drives.length})
            </h4>

            <div className="table-responsive">
              <table className="table table-vcenter card-table">
                <thead>
                  <tr>
                    <th>{t('DRIVE_SETUP_DRIVE_PATH', 'Device / Path')}</th>
                    <th>{t('DRIVE_SETUP_DRIVE_NAME', 'Name')}</th>
                    <th>{t('DRIVE_SETUP_DRIVE_SIZE', 'Size')}</th>
                    <th>{t('DRIVE_SETUP_DRIVE_TYPE', 'Type')}</th>
                    <th>{t('DRIVE_SETUP_DRIVE_MODEL', 'Model')}</th>
                    <th>{t('DRIVE_SETUP_DRIVE_SERIAL', 'Serial')}</th>
                  </tr>
                </thead>
                <tbody>
                  {poolStatus.drives.map((d: any, idx: number) => {
                    const devPath = d.path || d.device || d.stable_id || `Drive ${idx + 1}`;
                    const devName = d.name || d.device || '-';
                    const devSize = d.size_human || d.size || formatBytes(d.size_bytes);
                    const devType = d.type || 'Storage';
                    const devModel = d.model || '-';
                    const devSerial = d.serial || '-';

                    return (
                      <tr key={devPath + idx}>
                        <td className="font-monospace text-body small">{devPath}</td>
                        <td className="fw-semibold text-body">{devName}</td>
                        <td className="text-body">{devSize}</td>
                        <td>
                          <span className="badge bg-secondary text-white">{devType}</span>
                        </td>
                        <td className="text-secondary small">{devModel}</td>
                        <td className="font-monospace text-secondary small">{devSerial}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    );
  }

  // -------------------------------------------------------------
  // VIEW B: Drive Setup Creation Wizard (from commit 81b3084d)
  // Displayed only if zpool was skipped during initial wizard
  // -------------------------------------------------------------
  return (
    <div className="d-flex flex-column gap-4">
      {/* Notice Banner: Skipped during initial wizard */}
      <div className="alert alert-warning py-3 px-4 mb-0 d-flex align-items-start gap-3" role="alert">
        <IconAlertTriangle size={24} className="text-warning flex-shrink-0 mt-1" />
        <div>
          <h4 className="alert-heading mb-1 text-warning">
            {t('DRIVE_SETUP_SKIPPED_NOTICE_TITLE', 'Storage Pool Not Configured')}
          </h4>
          <p className="mb-0 small text-body">
            {t(
              'DRIVE_SETUP_SKIPPED_NOTICE_DESC',
              'Storage pool creation was skipped during the first-time Welcome Setup wizard (smritimegh-setup). You can scan your drives, select a redundant RAID layout, and initialize your storage pool below.',
            )}
          </p>
        </div>
      </div>

      {/* Header & Scan Button */}
      <div className="card p-4">
        <div className="d-flex flex-wrap align-items-center justify-content-between gap-3">
          <div>
            <h3 className="mb-1 text-body">{t('DRIVE_SETUP_TITLE', 'Drive Setup & Storage Pool')}</h3>
            <p className="text-secondary small mb-0">
              {t(
                'DRIVE_SETUP_SUBTITLE',
                'Scan host NVMe and HDD drives, configure a redundant ZFS pool (mypool at /mnt/storage), and redirect user data while keeping binaries on eMMC.',
              )}
            </p>
            {lastScanTime && (
              <div className="text-muted small mt-1">
                {t('DRIVE_SETUP_LAST_SCAN', 'Last scan: {{time}}', {
                  time: new Date(lastScanTime).toLocaleString(),
                })}
              </div>
            )}
          </div>

          <Button intent="primary" onClick={handleScanDrives} disabled={scanning || creating}>
            <IconRefresh size={18} className={`me-1 ${scanning ? 'animate-spin' : ''}`} />
            {scanning ? t('DRIVE_SETUP_SCANNING', 'Scanning Drives...') : t('DRIVE_SETUP_SCAN_BTN', 'Scan Drives')}
          </Button>
        </div>

        {error && (
          <div className="alert alert-danger py-2 mt-3 mb-0 small" role="alert">
            {error}
          </div>
        )}

        {successMessage && (
          <div className="alert alert-success py-2 mt-3 mb-0 small" role="alert">
            {successMessage}
          </div>
        )}
      </div>

      {/* Detected Drives List */}
      <div className="card p-4">
        <div className="d-flex align-items-center justify-content-between mb-3">
          <h4 className="mb-0 text-body d-flex align-items-center gap-2">
            <IconDisc size={20} className="text-primary" />
            {t('DRIVE_SETUP_DETECTED_DRIVES', 'Detected Host Drives')} ({drives.length})
          </h4>

          {drives.length > 0 && (
            <div className="d-flex align-items-center gap-2">
              <button
                type="button"
                className="btn btn-sm btn-link text-decoration-none p-0"
                onClick={handleSelectAllDrives}
              >
                {selectedDevicePaths.length === drives.length
                  ? t('DRIVE_SETUP_DESELECT_ALL', 'Deselect All')
                  : t('DRIVE_SETUP_SELECT_ALL', 'Select All')}
              </button>
            </div>
          )}
        </div>

        {drives.length === 0 ? (
          <div className="text-center py-4 text-secondary">
            <IconDatabase size={40} className="mb-2 text-muted" />
            <p className="mb-2">{t('DRIVE_SETUP_NO_DRIVES', 'No storage drives detected yet.')}</p>
            <p className="small text-muted mb-3">
              {t('DRIVE_SETUP_NO_DRIVES_HINT', 'Connect your NVMe or SATA drives to the system and click "Scan Drives".')}
            </p>
            <Button intent="default" size="sm" onClick={handleScanDrives} disabled={scanning}>
              <IconRefresh size={16} className="me-1" />
              {t('DRIVE_SETUP_SCAN_BTN', 'Scan Drives')}
            </Button>
          </div>
        ) : (
          <div className="table-responsive">
            <table className="table table-vcenter card-table">
              <thead>
                <tr>
                  <th style={{ width: '40px' }}>
                    <input
                      type="checkbox"
                      className="form-check-input"
                      checked={drives.length > 0 && selectedDevicePaths.length === drives.length}
                      onChange={handleSelectAllDrives}
                      aria-label="Select all drives"
                    />
                  </th>
                  <th>{t('DRIVE_SETUP_DRIVE_DEVICE', 'Device')}</th>
                  <th>{t('DRIVE_SETUP_DRIVE_NAME', 'Name')}</th>
                  <th>{t('DRIVE_SETUP_DRIVE_SIZE', 'Size')}</th>
                  <th>{t('DRIVE_SETUP_DRIVE_TYPE', 'Type')}</th>
                  <th>{t('DRIVE_SETUP_DRIVE_MODEL', 'Model / Serial')}</th>
                </tr>
              </thead>
              <tbody>
                {drives.map((d) => {
                  const isChecked = selectedDevicePaths.includes(d.device);
                  return (
                    <tr
                      key={d.device}
                      className={isChecked ? 'table-active' : ''}
                      onClick={() => handleSelectDrive(d.device)}
                      style={{ cursor: 'pointer' }}
                    >
                      <td onClick={(e) => e.stopPropagation()}>
                        <input
                          type="checkbox"
                          className="form-check-input"
                          checked={isChecked}
                          onChange={() => handleSelectDrive(d.device)}
                          aria-label={`Select ${d.device}`}
                        />
                      </td>
                      <td className="font-monospace text-body">{d.device}</td>
                      <td className="fw-semibold text-body">{d.name}</td>
                      <td className="text-body">{d.size}</td>
                      <td>
                        <span
                          className={`badge ${
                            d.type === 'NVMe' ? 'bg-primary' : d.type === 'SSD' ? 'bg-info' : 'bg-secondary'
                          } text-white`}
                        >
                          {d.type}
                        </span>
                      </td>
                      <td className="text-secondary small">
                        {d.model || '-'} {d.serial ? `(${d.serial})` : ''}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* RAID Configuration Section */}
      {drives.length > 0 && (
        <div className="card p-4">
          <h4 className="mb-2 text-body d-flex align-items-center gap-2">
            <IconFolder size={20} className="text-primary" />
            {t('DRIVE_SETUP_RAID_CONFIG', 'RAID Configuration')}
          </h4>
          <p className="text-secondary small mb-4">
            {t(
              'DRIVE_SETUP_RAID_DESC',
              'Choose your desired data redundancy layout based on the number of drives selected ({{count}} selected).',
              { count: selectedDrives.length },
            )}
          </p>

          <div className="row g-3">
            {ALL_RAID_OPTIONS.map((opt) => {
              const count = selectedDrives.length;
              const isEligible = count >= opt.minDrives;
              const isSelected = selectedRaidType === opt.value;
              const isRecommended = opt.recommendedFor?.includes(count);

              return (
                <div key={opt.value} className="col-12 col-md-6 col-lg-4">
                  <div
                    className={`card h-100 p-3 border transition-all ${
                      isSelected ? 'border-primary shadow-sm bg-surface-secondary' : isEligible ? 'hover-shadow' : 'opacity-50'
                    }`}
                    style={{
                      cursor: isEligible ? 'pointer' : 'not-allowed',
                      borderWidth: isSelected ? '2px' : '1px',
                    }}
                    onClick={() => {
                      if (isEligible) setSelectedRaidType(opt.value);
                    }}
                  >
                    <div className="d-flex align-items-start justify-content-between mb-2">
                      <div className="fw-bold text-body fs-5">{opt.label}</div>
                      {isRecommended && (
                        <span className="badge bg-success text-white small">
                          {t('DRIVE_SETUP_RECOMMENDED', 'Recommended')}
                        </span>
                      )}
                    </div>

                    <div className="text-secondary small mb-3 flex-grow-1">{opt.description}</div>

                    <div className="border-top pt-2 mt-auto">
                      <div className="text-muted small mb-1">
                        <strong>Min Drives:</strong> {opt.minDrives}
                      </div>
                      <div className="text-muted small">
                        <strong>Redundancy:</strong> {opt.faultTolerance}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Configuration Summary & Action */}
          <div className="mt-4 pt-3 border-top d-flex flex-wrap align-items-center justify-content-between gap-3">
            <div>
              <div className="fw-semibold text-body">
                {t('DRIVE_SETUP_SELECTED_SUMMARY', '{{count}} drive(s) selected', {
                  count: selectedDrives.length,
                })}{' '}
                {selectedRaidType && `• ${selectedRaidType.toUpperCase()}`}
                {estimatedCapacity && (
                  <span className="text-success ms-2 font-monospace">
                    (~{estimatedCapacity} {t('DRIVE_SETUP_USABLE', 'usable')})
                  </span>
                )}
              </div>
              <div className="text-muted small mt-1">
                Pool target mountpoint: <code className="font-monospace text-body bg-body-secondary px-1 rounded">/mnt/storage</code> (App data will be
                redirected here)
              </div>
            </div>

            <Button
              intent="primary"
              size="lg"
              disabled={creating || selectedDrives.length === 0 || !selectedRaidType}
              onClick={() => setConfirmModalOpen(true)}
            >
              <IconDeviceFloppy size={18} className="me-1" />
              {creating ? t('DRIVE_SETUP_CREATING', 'Creating Pool & Restarting...') : t('DRIVE_SETUP_CREATE_BTN', 'Create ZFS Pool')}
            </Button>
          </div>
        </div>
      )}

      {/* Confirmation Dialog */}
      <Dialog open={confirmModalOpen} onOpenChange={setConfirmModalOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="d-flex align-items-center gap-2 text-danger">
              <IconAlertTriangle size={24} />
              {t('DRIVE_SETUP_CONFIRM_TITLE', 'Confirm ZFS Pool Creation')}
            </DialogTitle>
            <DialogDescription className="text-secondary">
              {t('DRIVE_SETUP_CONFIRM_DESC', 'Are you sure you want to create the ZFS pool with the selected configuration?')}
            </DialogDescription>
          </DialogHeader>

          <div className="py-2">
            <div className="alert alert-danger py-2 mb-3">
              <strong>{t('DRIVE_SETUP_WARNING_HEAD', 'DATA LOSS WARNING:')}</strong>{' '}
              {t('DRIVE_SETUP_WARNING_BODY', 'All existing partitions and data on the following drives will be permanently erased:')}
            </div>

            {/* Smritimegh Restart & Data Migration Warning */}
            <div className="alert alert-warning py-2 mb-3 d-flex align-items-start gap-2" role="alert">
              <IconRefresh size={20} className="text-warning flex-shrink-0 mt-1" />
              <div className="small">
                <strong>{t('DRIVE_SETUP_RESTART_WARNING_TITLE', 'System Restart & Data Migration:')}</strong>{' '}
                {t(
                  'DRIVE_SETUP_RESTART_WARNING_DESC',
                  'When you proceed, existing app-data (/opt/smritimegh/app-data) will be copied to the new zpool (/mnt/storage/smritimegh/app-data). All other system folders and configurations will remain as-is in /opt/smritimegh on eMMC. Smritimegh will automatically restart immediately after pool creation.',
                )}
              </div>
            </div>

            <ul className="list-group mb-3 font-monospace small">
              {selectedDrives.map((d) => (
                <li key={d.device} className="list-group-item d-flex justify-content-between align-items-center py-2 text-body">
                  <span>
                    {d.device} ({d.name})
                  </span>
                  <span className="badge bg-secondary text-white">
                    {d.size} - {d.type}
                  </span>
                </li>
              ))}
            </ul>

            <div className="card p-3 bg-surface-secondary text-body small border">
              <div className="mb-1">
                • Pool Name: <strong className="text-body">mypool</strong>
              </div>
              <div className="mb-1">
                • RAID Type: <strong className="text-body">{selectedRaidType.toUpperCase()}</strong>
              </div>
              <div className="mb-1">
                • Mountpoint: <strong className="text-body">/mnt/storage</strong>
              </div>
              <div className="mb-1">
                • App Data Migration: <strong className="text-body">Only /opt/smritimegh/app-data</strong> will be copied to{' '}
                <code className="font-monospace text-body bg-body-secondary px-1 rounded">/mnt/storage/smritimegh/app-data</code>
              </div>
              <div className="mb-1">
                • System & State Folders: <strong className="text-body">Remain unchanged</strong> on eMMC in{' '}
                <code className="font-monospace text-body bg-body-secondary px-1 rounded">/opt/smritimegh</code>
              </div>
              <div>
                • Service Action: <strong className="text-warning">Smritimegh will automatically restart</strong>
              </div>
            </div>
          </div>

          <DialogFooter className="gap-2">
            <Button intent="default" onClick={() => setConfirmModalOpen(false)} disabled={creating}>
              {t('COMMON_CANCEL', 'Cancel')}
            </Button>
            <Button intent="danger" onClick={handleConfirmCreate} disabled={creating}>
              {creating
                ? t('DRIVE_SETUP_CREATING', 'Creating Pool & Restarting...')
                : t('DRIVE_SETUP_CONFIRM_PROCEED', 'Format Drives & Create Pool')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
