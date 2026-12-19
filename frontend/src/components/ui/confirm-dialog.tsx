import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react';
import { Dialog } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/lib/i18n';

interface ConfirmOptions {
  title?: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
}

interface ConfirmContextValue {
  confirm: (options: ConfirmOptions) => Promise<boolean>;
}

const ConfirmContext = createContext<ConfirmContextValue | null>(null);

export function ConfirmProvider({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  const [options, setOptions] = useState<ConfirmOptions | null>(null);
  const resolverRef = useRef<((value: boolean) => void) | null>(null);

  const confirm = useCallback((opts: ConfirmOptions) => {
    return new Promise<boolean>((resolve) => {
      resolverRef.current = resolve;
      setOptions(opts);
    });
  }, []);

  const handleClose = useCallback((accepted: boolean) => {
    const resolve = resolverRef.current;
    resolverRef.current = null;
    setOptions(null);
    resolve?.(accepted);
  }, []);

  return (
    <ConfirmContext.Provider value={{ confirm }}>
      {children}
      <Dialog
        id="confirm-dialog"
        open={options !== null}
        onOpenChange={(isOpen) => {
          if (!isOpen) handleClose(false);
        }}
        title={options?.title ?? t('confirmActionTitle')}
        maxWidthClass="max-w-md"
        closeLabel={t('close')}
        footer={
          <>
            <Button
              variant="outline"
              autoFocus
              onClick={() => handleClose(false)}
              data-testid="confirm-cancel"
            >
              {options?.cancelLabel ?? t('cancel')}
            </Button>
            <Button
              variant={options?.destructive ? 'destructive' : 'primary'}
              onClick={() => handleClose(true)}
              data-testid="confirm-ok"
            >
              {options?.confirmLabel ?? t('confirm')}
            </Button>
          </>
        }
      >
        <p className="whitespace-pre-wrap text-sm text-slate-700">{options?.message}</p>
      </Dialog>
    </ConfirmContext.Provider>
  );
}

export function useConfirm() {
  const ctx = useContext(ConfirmContext);
  if (!ctx) throw new Error('useConfirm must be used within ConfirmProvider');
  return ctx;
}
