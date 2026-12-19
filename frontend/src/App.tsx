import { useState } from 'react';
import { I18nProvider } from '@/lib/i18n';
import { ToastProvider } from '@/components/ui/toast';
import { ConfirmProvider } from '@/components/ui/confirm-dialog';
import { Header, type PageId } from '@/components/Header';
import { MembersPage } from '@/features/members/MembersPage';
import { SchedulesPage } from '@/features/schedules/SchedulesPage';
import { AssignmentsPage } from '@/features/assignments/AssignmentsPage';
import { HistoryDialog } from '@/features/history/HistoryDialog';
import { getCurrentFiscalYear } from '@/lib/date';

function AppShell() {
  const now = new Date();
  const [activePage, setActivePage] = useState<PageId>('members');
  const [fiscalYear, setFiscalYear] = useState<number>(() => getCurrentFiscalYear(now));
  const [month, setMonth] = useState<number>(() => now.getMonth() + 1);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [refreshSignal, setRefreshSignal] = useState(0);

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <Header
        activePage={activePage}
        onSelectPage={setActivePage}
        fiscalYear={fiscalYear}
        onChangeFiscalYear={setFiscalYear}
        month={month}
        onChangeMonth={setMonth}
        onOpenHistory={() => setHistoryOpen(true)}
      />

      <main className="mx-auto max-w-6xl px-4 py-6">
        {activePage === 'members' && <MembersPage refreshSignal={refreshSignal} />}
        {activePage === 'schedules' && (
          <SchedulesPage fiscalYear={fiscalYear} month={month} refreshSignal={refreshSignal} />
        )}
        {activePage === 'assignments' && (
          <AssignmentsPage fiscalYear={fiscalYear} month={month} refreshSignal={refreshSignal} />
        )}
      </main>

      <HistoryDialog
        open={historyOpen}
        onOpenChange={setHistoryOpen}
        onRestored={() => setRefreshSignal((s) => s + 1)}
      />
    </div>
  );
}

export function App() {
  return (
    <I18nProvider>
      <ToastProvider>
        <ConfirmProvider>
          <AppShell />
        </ConfirmProvider>
      </ToastProvider>
    </I18nProvider>
  );
}
