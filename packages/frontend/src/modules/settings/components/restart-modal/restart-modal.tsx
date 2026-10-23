import { Button } from '@/components/ui/Button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/Dialog';
import { useDisclosure } from '@/lib/hooks/use-disclosure';
import { useTimeoutReload } from '@/lib/hooks/use-timeout-reload';
import type { TranslatableError } from '@/types/error.types';
import { IconClock, IconPower, IconRefresh } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { useTranslation } from 'react-i18next';

const restartSystem = async () => {
  const response = await fetch('/api/system/restart', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
  });

  if (!response.ok) {
    throw new Error('Failed to restart system');
  }

  return response.json();
};

export const RestartModal = () => {
  const RestartModalDisclosure = useDisclosure();
  const { t } = useTranslation();
  const { isCountingDown, timeLeft, progressPercent, startCountdown, reloadNow } = useTimeoutReload(90);

  const restart = useMutation({
    mutationFn: restartSystem,
    onSuccess: () => {
      toast.success(t('SETTINGS_ACTIONS_RESTART_SUCCESS'));
      startCountdown();
    },
    onError: (e: TranslatableError) => {
      toast.error(t(e.message, e.intlParams));
    },
  });

  const handleOpenChange = (open: boolean) => {
    if (isCountingDown) return;
    if (open) {
      RestartModalDisclosure.open();
    } else {
      RestartModalDisclosure.close();
    }
  };

  return (
    <div>
      <Button
        disabled={isCountingDown}
        loading={restart.isPending}
        onClick={() => RestartModalDisclosure.open()}
      >
        {isCountingDown
          ? t('SETTINGS_ACTIONS_RESTARTING', 'Restarting ({{seconds}}s)...', { seconds: timeLeft })
          : t('SETTINGS_ACTIONS_RESTART_MODAL_BUTTON')}
      </Button>

      <Dialog open={RestartModalDisclosure.isOpen || isCountingDown} onOpenChange={handleOpenChange}>
        {isCountingDown ? (
          <DialogContent
            size="sm"
            type="warning"
            hideCloseButton={true}
            onPointerDownOutside={(e) => e.preventDefault()}
            onEscapeKeyDown={(e) => e.preventDefault()}
            onInteractOutside={(e) => e.preventDefault()}
          >
            <DialogHeader>
              <DialogTitle className="d-flex align-items-center gap-2">
                <IconPower size={20} className="text-warning" />
                {t('SETTINGS_ACTIONS_RESTARTING_TITLE', 'Smritimegh is Restarting...')}
              </DialogTitle>
            </DialogHeader>
            <DialogDescription>
              <div className="py-2">
                <div className="text-center my-3">
                  <div className="mb-3">
                    <div className="spinner-border text-warning" role="status" style={{ width: '3rem', height: '3rem' }}>
                      <span className="visually-hidden">Restarting...</span>
                    </div>
                  </div>
                  <div className="fw-bold fs-3 text-body mb-1">{timeLeft}s</div>
                  <p className="text-secondary small mb-3">
                    {t(
                      'SETTINGS_ACTIONS_RESTART_COUNTDOWN_DESC',
                      'Smritimegh is restarting. Please wait while the system services reload. The tab will automatically reload after timeout.',
                    )}
                  </p>
                </div>

                <div className="card bg-surface-secondary border p-3">
                  <div className="d-flex justify-content-between align-items-center mb-2 small">
                    <span className="text-secondary">{t('SETTINGS_ACTIONS_TIMEOUT_PROGRESS', 'Restart Progress')}</span>
                    <span className="fw-semibold text-body">{progressPercent}%</span>
                  </div>
                  <div className="progress progress-sm">
                    <div
                      className="progress-bar progress-bar-striped progress-bar-animated bg-warning"
                      role="progressbar"
                      style={{ width: `${progressPercent}%` }}
                      aria-valuenow={progressPercent}
                      aria-valuemin={0}
                      aria-valuemax={100}
                    />
                  </div>
                  <div className="text-secondary small text-center mt-2">
                    {t(
                      'SETTINGS_ACTIONS_TIMEOUT_RELOAD_DESC',
                      'Reloading tab in {{seconds}} seconds...',
                      { seconds: timeLeft },
                    )}
                  </div>
                </div>
              </div>
            </DialogDescription>
            <DialogFooter className="d-flex justify-content-between align-items-center">
              <span className="text-secondary small">
                {t('SETTINGS_ACTIONS_TIMEOUT_LABEL', 'Timeout: 90s')}
              </span>
              <Button intent="default" size="sm" onClick={reloadNow}>
                <IconRefresh size={16} className="me-1" />
                {t('SETTINGS_ACTIONS_RELOAD_NOW', 'Reload Now')}
              </Button>
            </DialogFooter>
          </DialogContent>
        ) : (
          <DialogContent size="sm">
            <DialogHeader>
              <DialogTitle>{t('SETTINGS_ACTIONS_RESTART_TITLE')}</DialogTitle>
            </DialogHeader>
            <DialogDescription>
              <span className="text-muted">{t('SETTINGS_ACTIONS_RESTART_MODAL_SUBTITLE')}</span>
              <div className="alert alert-warning py-2 mt-3 mb-0 d-flex align-items-center gap-2">
                <IconClock size={18} className="flex-shrink-0" />
                <span className="small">
                  {t(
                    'SETTINGS_ACTIONS_RESTART_TIMEOUT_NOTICE',
                    'System restart takes about 90 seconds. The page will display a countdown and reload automatically.',
                  )}
                </span>
              </div>
            </DialogDescription>
            <DialogFooter className="gap-2">
              <Button intent="default" disabled={restart.isPending} onClick={() => RestartModalDisclosure.close()}>
                {t('COMMON_CANCEL', 'Cancel')}
              </Button>
              <Button intent="success" loading={restart.isPending} onClick={() => restart.mutate()}>
                {t('SETTINGS_ACTIONS_RESTART_MODAL_BUTTON')}
              </Button>
            </DialogFooter>
          </DialogContent>
        )}
      </Dialog>
    </div>
  );
};
