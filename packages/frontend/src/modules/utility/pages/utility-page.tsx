import { Button } from '@/components/ui/Button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs/tabs';
import { copyTextToClipboard } from '@/lib/helpers/text-helpers';
import { useAuthenticatedFetch } from '@/lib/hooks/use-authenticated-fetch';
import {
  IconBrandApple,
  IconBrandWindows,
  IconCheck,
  IconCode,
  IconCopy,
  IconDeviceDesktop,
  IconDownload,
  IconEye,
  IconEyeClosed,
  IconKey,
  IconPlug,
  IconServer,
  IconTerminal,
  IconTerminal2,
  IconUser,
} from '@tabler/icons-react';
import React, { useState } from 'react';
import toast from 'react-hot-toast';
import { useTranslation } from 'react-i18next';

interface RemoteAccessInfo {
  ultraviewer: {
    downloadUrl: string;
    subtitle: string;
  };
  ssh: {
    host: string;
    port: number;
    username: string;
    password: string;
    connectionHelp: {
      windows: string;
      linux: string;
      mac: string;
      putty: string;
    };
  };
}

const DEFAULT_INFO: RemoteAccessInfo = {
  ultraviewer: {
    downloadUrl: 'https://ultraviewer.net/en/download.html',
    subtitle: 'only supported for windows client',
  },
  ssh: {
    host: 'smritimegh.local',
    port: 25432,
    username: 'smadmin',
    password: 'SM@dmin@098',
    connectionHelp: {
      windows: 'ssh -p 25432 smadmin@smritimegh.local',
      linux: 'ssh -p 25432 smadmin@smritimegh.local',
      mac: 'ssh -p 25432 smadmin@smritimegh.local',
      putty: 'putty.exe -P 25432 smadmin@smritimegh.local',
    },
  },
};

export default function UtilityPage() {
  const { t } = useTranslation();
  const authenticatedFetch = useAuthenticatedFetch();
  const [info, setInfo] = useState<RemoteAccessInfo>(DEFAULT_INFO);
  const [showPassword, setShowPassword] = useState(false);
  const [copiedField, setCopiedField] = useState<string | null>(null);

  React.useEffect(() => {
    const fetchRemoteAccess = async () => {
      try {
        const res = await authenticatedFetch('/api/utility/remote-access');
        if (!res.ok) return;
        const data = await res.json();
        if (data?.ssh && data?.ultraviewer) {
          setInfo(data);
        }
      } catch {
        // Fall back to default static credentials if API is unavailable
      }
    };
    void fetchRemoteAccess();
  }, [authenticatedFetch]);

  const copyToClipboard = async (text: string, label: string, fieldKey?: string) => {
    const ok = await copyTextToClipboard(text);
    if (ok) {
      if (fieldKey) {
        setCopiedField(fieldKey);
        setTimeout(() => {
          setCopiedField((curr) => (curr === fieldKey ? null : curr));
        }, 2000);
      }
      toast.success(`${label} ${t('UTILITY_COPIED_TO_CLIPBOARD', 'copied to clipboard!')}`);
    } else {
      toast.error(`Failed to copy ${label}`);
    }
  };

  return (
    <div className="d-flex flex-column gap-3">
      <Tabs defaultValue="remote-access" className="w-100">
        <TabsList>
          <TabsTrigger value="remote-access" className="d-flex align-items-center gap-2">
            <IconTerminal size={18} className="text-primary" />
            <span>{t('UTILITY_TAB_REMOTE_ACCESS', 'Remote Access')}</span>
          </TabsTrigger>
        </TabsList>

        <TabsContent value="remote-access">
          <div className="d-flex flex-column gap-4">
            {/* Header 1: Ultra Viewer */}
            <div className="card p-4 border bg-surface-secondary">
              <div className="d-flex justify-content-between align-items-center flex-wrap gap-3">
                <div className="d-flex align-items-center gap-3">
                  <div
                    className="p-3 bg-primary-subtle text-primary rounded-3 d-flex align-items-center justify-content-center"
                    style={{ width: 52, height: 52 }}
                  >
                    <IconDeviceDesktop size={26} />
                  </div>
                  <div>
                    <div className="d-flex align-items-center gap-2 flex-wrap">
                      <h3 className="m-0 fw-bold">{t('UTILITY_ULTRAVIEWER_TITLE', 'Ultra Viewer')}</h3>
                      <span className="badge bg-blue-lt text-uppercase font-monospace" style={{ fontSize: '0.7rem' }}>
                        Windows
                      </span>
                    </div>
                    <div className="text-secondary small mt-1">
                      {t('UTILITY_ULTRAVIEWER_SUBTITLE', info.ultraviewer.subtitle || 'Only supported for Windows clients.')}
                    </div>
                  </div>
                </div>
                <div>
                  <a
                    href={info.ultraviewer.downloadUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn btn-primary d-inline-flex align-items-center gap-2"
                  >
                    <IconDownload size={18} />
                    <span>{t('UTILITY_ULTRAVIEWER_DOWNLOAD_BTN', 'Download Ultra Viewer')}</span>
                  </a>
                </div>
              </div>
            </div>

            {/* Header 2: SSH */}
            <div className="card p-4 border">
              <div className="d-flex align-items-center justify-content-between flex-wrap gap-2 pb-3 mb-4 border-bottom">
                <div className="d-flex align-items-center gap-3">
                  <div
                    className="p-3 bg-success-subtle text-success rounded-3 d-flex align-items-center justify-content-center"
                    style={{ width: 52, height: 52 }}
                  >
                    <IconTerminal2 size={26} />
                  </div>
                  <div>
                    <div className="d-flex align-items-center gap-2">
                      <h3 className="m-0 fw-bold">{t('UTILITY_SSH_TITLE', 'SSH Access')}</h3>
                      <span className="badge bg-success-lt font-monospace" style={{ fontSize: '0.7rem' }}>
                        Port {info.ssh.port}
                      </span>
                    </div>
                    <div className="text-secondary small mt-1">
                      {t('UTILITY_SSH_SUBTITLE', 'Direct secure shell and SFTP access to manage your system.')}
                    </div>
                  </div>
                </div>
              </div>

              {/* SSH Credentials Form */}
              <form onSubmit={(e) => e.preventDefault()} autoComplete="off" className="mb-4">
                <div className="row g-3">
                  {/* Local Domain */}
                  <div className="col-md-6 col-lg-3">
                    <label htmlFor="ssh-local-domain" className="form-label d-flex align-items-center gap-1 fw-medium text-secondary small">
                      <IconServer size={15} className="text-primary" />
                      <span>{t('UTILITY_SSH_LOCAL_DOMAIN', 'Local Domain')}</span>
                    </label>
                    <div className="input-group">
                      <input
                        id="ssh-local-domain"
                        name="ssh-local-domain"
                        type="text"
                        className="form-control font-monospace"
                        value={info.ssh.host}
                        readOnly
                        autoComplete="off"
                      />
                      <Button
                        variant="outline"
                        type="button"
                        onClick={() => copyToClipboard(info.ssh.host, t('UTILITY_SSH_LOCAL_DOMAIN', 'Local Domain'), 'domain')}
                        aria-label="Copy Local Domain"
                        title="Copy Local Domain"
                      >
                        {copiedField === 'domain' ? <IconCheck size={16} className="text-success" /> : <IconCopy size={16} />}
                      </Button>
                    </div>
                  </div>

                  {/* Port */}
                  <div className="col-md-6 col-lg-3">
                    <label htmlFor="ssh-port" className="form-label d-flex align-items-center gap-1 fw-medium text-secondary small">
                      <IconPlug size={15} className="text-primary" />
                      <span>{t('UTILITY_SSH_PORT', 'Port')}</span>
                    </label>
                    <div className="input-group">
                      <input
                        id="ssh-port"
                        name="ssh-port"
                        type="text"
                        className="form-control font-monospace"
                        value={info.ssh.port}
                        readOnly
                        autoComplete="off"
                      />
                      <Button
                        variant="outline"
                        type="button"
                        onClick={() => copyToClipboard(String(info.ssh.port), t('UTILITY_SSH_PORT', 'Port'), 'port')}
                        aria-label="Copy Port"
                        title="Copy Port"
                      >
                        {copiedField === 'port' ? <IconCheck size={16} className="text-success" /> : <IconCopy size={16} />}
                      </Button>
                    </div>
                  </div>

                  {/* Username */}
                  <div className="col-md-6 col-lg-3">
                    <label htmlFor="ssh-username" className="form-label d-flex align-items-center gap-1 fw-medium text-secondary small">
                      <IconUser size={15} className="text-primary" />
                      <span>{t('UTILITY_SSH_USERNAME', 'Username')}</span>
                    </label>
                    <div className="input-group">
                      <input
                        id="ssh-username"
                        name="ssh-username"
                        type="text"
                        className="form-control font-monospace"
                        value={info.ssh.username}
                        readOnly
                        autoComplete="username"
                      />
                      <Button
                        variant="outline"
                        type="button"
                        onClick={() => copyToClipboard(info.ssh.username, t('UTILITY_SSH_USERNAME', 'Username'), 'username')}
                        aria-label="Copy Username"
                        title="Copy Username"
                      >
                        {copiedField === 'username' ? <IconCheck size={16} className="text-success" /> : <IconCopy size={16} />}
                      </Button>
                    </div>
                  </div>

                  {/* Password */}
                  <div className="col-md-6 col-lg-3">
                    <label htmlFor="ssh-password" className="form-label d-flex align-items-center gap-1 fw-medium text-secondary small">
                      <IconKey size={15} className="text-primary" />
                      <span>{t('UTILITY_SSH_PASSWORD', 'Password')}</span>
                    </label>
                    <div className="input-group">
                      <input
                        id="ssh-password"
                        name="ssh-password"
                        type={showPassword ? 'text' : 'password'}
                        className="form-control font-monospace"
                        value={info.ssh.password}
                        readOnly
                        autoComplete="current-password"
                      />
                      <Button
                        variant="outline"
                        type="button"
                        onClick={() => setShowPassword(!showPassword)}
                        aria-label={showPassword ? t('APP_INSTALL_FORM_HIDE_PASSWORD', 'Hide password') : t('APP_INSTALL_FORM_SHOW_PASSWORD', 'Show password')}
                        title={showPassword ? t('APP_INSTALL_FORM_HIDE_PASSWORD', 'Hide password') : t('APP_INSTALL_FORM_SHOW_PASSWORD', 'Show password')}
                      >
                        {showPassword ? <IconEyeClosed size={16} /> : <IconEye size={16} />}
                      </Button>
                      <Button
                        variant="outline"
                        type="button"
                        onClick={() => copyToClipboard(info.ssh.password, t('UTILITY_SSH_PASSWORD', 'Password'), 'password')}
                        aria-label="Copy Password"
                        title="Copy Password"
                      >
                        {copiedField === 'password' ? <IconCheck size={16} className="text-success" /> : <IconCopy size={16} />}
                      </Button>
                    </div>
                  </div>
                </div>
              </form>

              {/* Connection Help */}
              <div className="border-top pt-4">
                <div className="mb-3">
                  <h4 className="m-0 d-flex align-items-center gap-2 fw-semibold">
                    <IconCode size={20} className="text-primary" />
                    <span>{t('UTILITY_SSH_CONNECTION_HELP', 'Connection Help')}</span>
                  </h4>
                  <div className="text-secondary small mt-1">
                    {t('UTILITY_SSH_CONNECTION_HELP_SUBTITLE', 'Quick command templates to connect from your preferred OS or terminal.')}
                  </div>
                </div>

                <div className="row g-3">
                  {/* Windows */}
                  <div className="col-md-6">
                    <div className="card h-100 border bg-surface-secondary">
                      <div className="card-body p-3 d-flex flex-column justify-content-between">
                        <div className="fw-semibold mb-2 d-flex align-items-center gap-2 text-body">
                          <IconBrandWindows size={18} className="text-primary" />
                          <span>{t('UTILITY_SSH_HELP_WINDOWS', 'Windows (PowerShell / CMD)')}</span>
                        </div>
                        <div
                          className="d-flex align-items-center justify-content-between font-monospace bg-dark text-light p-2 px-3 rounded border"
                          style={{ cursor: 'pointer' }}
                          onClick={() => copyToClipboard(info.ssh.connectionHelp.windows, 'Windows command', 'cmd-windows')}
                          title="Click to copy"
                        >
                          <code className="text-light bg-transparent p-0 user-select-all text-truncate me-2" style={{ fontSize: '0.875rem' }}>
                            {info.ssh.connectionHelp.windows}
                          </code>
                          <Button
                            size="sm"
                            variant="ghost"
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              copyToClipboard(info.ssh.connectionHelp.windows, 'Windows command', 'cmd-windows');
                            }}
                            aria-label="Copy Windows Command"
                            className="text-white-50 p-1"
                          >
                            {copiedField === 'cmd-windows' ? <IconCheck size={16} className="text-success" /> : <IconCopy size={16} />}
                          </Button>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Linux */}
                  <div className="col-md-6">
                    <div className="card h-100 border bg-surface-secondary">
                      <div className="card-body p-3 d-flex flex-column justify-content-between">
                        <div className="fw-semibold mb-2 d-flex align-items-center gap-2 text-body">
                          <IconTerminal2 size={18} className="text-success" />
                          <span>{t('UTILITY_SSH_HELP_LINUX', 'Linux')}</span>
                        </div>
                        <div
                          className="d-flex align-items-center justify-content-between font-monospace bg-dark text-light p-2 px-3 rounded border"
                          style={{ cursor: 'pointer' }}
                          onClick={() => copyToClipboard(info.ssh.connectionHelp.linux, 'Linux command', 'cmd-linux')}
                          title="Click to copy"
                        >
                          <code className="text-light bg-transparent p-0 user-select-all text-truncate me-2" style={{ fontSize: '0.875rem' }}>
                            {info.ssh.connectionHelp.linux}
                          </code>
                          <Button
                            size="sm"
                            variant="ghost"
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              copyToClipboard(info.ssh.connectionHelp.linux, 'Linux command', 'cmd-linux');
                            }}
                            aria-label="Copy Linux Command"
                            className="text-white-50 p-1"
                          >
                            {copiedField === 'cmd-linux' ? <IconCheck size={16} className="text-success" /> : <IconCopy size={16} />}
                          </Button>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* macOS */}
                  <div className="col-md-6">
                    <div className="card h-100 border bg-surface-secondary">
                      <div className="card-body p-3 d-flex flex-column justify-content-between">
                        <div className="fw-semibold mb-2 d-flex align-items-center gap-2 text-body">
                          <IconBrandApple size={18} className="text-body" />
                          <span>{t('UTILITY_SSH_HELP_MAC', 'macOS')}</span>
                        </div>
                        <div
                          className="d-flex align-items-center justify-content-between font-monospace bg-dark text-light p-2 px-3 rounded border"
                          style={{ cursor: 'pointer' }}
                          onClick={() => copyToClipboard(info.ssh.connectionHelp.mac, 'macOS command', 'cmd-mac')}
                          title="Click to copy"
                        >
                          <code className="text-light bg-transparent p-0 user-select-all text-truncate me-2" style={{ fontSize: '0.875rem' }}>
                            {info.ssh.connectionHelp.mac}
                          </code>
                          <Button
                            size="sm"
                            variant="ghost"
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              copyToClipboard(info.ssh.connectionHelp.mac, 'macOS command', 'cmd-mac');
                            }}
                            aria-label="Copy macOS Command"
                            className="text-white-50 p-1"
                          >
                            {copiedField === 'cmd-mac' ? <IconCheck size={16} className="text-success" /> : <IconCopy size={16} />}
                          </Button>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* PuTTY */}
                  <div className="col-md-6">
                    <div className="card h-100 border bg-surface-secondary">
                      <div className="card-body p-3 d-flex flex-column justify-content-between">
                        <div>
                          <div className="fw-semibold mb-2 d-flex align-items-center gap-2 text-body">
                            <IconTerminal size={18} className="text-warning" />
                            <span>{t('UTILITY_SSH_HELP_PUTTY', 'PuTTY')}</span>
                          </div>
                          <div
                            className="d-flex align-items-center justify-content-between font-monospace bg-dark text-light p-2 px-3 rounded border mb-2"
                            style={{ cursor: 'pointer' }}
                            onClick={() => copyToClipboard(info.ssh.connectionHelp.putty, 'PuTTY command', 'cmd-putty')}
                            title="Click to copy"
                          >
                            <code className="text-light bg-transparent p-0 user-select-all text-truncate me-2" style={{ fontSize: '0.875rem' }}>
                              {info.ssh.connectionHelp.putty}
                            </code>
                            <Button
                              size="sm"
                              variant="ghost"
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                copyToClipboard(info.ssh.connectionHelp.putty, 'PuTTY command', 'cmd-putty');
                              }}
                              aria-label="Copy PuTTY Command"
                              className="text-white-50 p-1"
                            >
                              {copiedField === 'cmd-putty' ? <IconCheck size={16} className="text-success" /> : <IconCopy size={16} />}
                            </Button>
                          </div>
                        </div>
                        <div className="text-secondary small d-flex align-items-center gap-3 pt-1">
                          <span>
                            Host: <strong className="text-body font-monospace">{info.ssh.host}</strong>
                          </span>
                          <span>•</span>
                          <span>
                            Port: <strong className="text-body font-monospace">{info.ssh.port}</strong>
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}
