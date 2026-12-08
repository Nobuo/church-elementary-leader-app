const HISTORY_ACTION_LABELS = {
  ja: {
    register_member: 'メンバー追加の前',
    update_member: 'メンバー編集の前',
    deactivate_member: 'メンバー無効化の前',
    reactivate_member: 'メンバー有効化の前',
    generate_monthly_schedule: 'スケジュール生成の前',
    toggle_schedule_exclusion: '除外日切替の前',
    toggle_schedule_event: 'イベント日切替の前',
    toggle_schedule_ebt: 'EBT日切替の前',
    toggle_schedule_split_class: '分級日切替の前',
    toggle_schedule_splitClass: '分級日切替の前',
    set_schedule_event_name: 'イベント名変更の前',
    update_schedule_split_type: '分級タイプ変更の前',
    update_schedule_leader_count: 'リーダー人数変更の前',
    generate_monthly_assignments: '割り当て自動生成の前',
    adjust_assignment: 'メンバー交代の前',
    unassign_member: '担当解除の前',
    assign_to_vacant_slot: '空き枠割り当ての前',
    create_assignment_group: 'グループ作成の前',
    delete_assignments_by_date: '日別割り当てクリアの前',
    delete_monthly_assignments: '月一括クリアの前',
  },
  en: {
    register_member: 'Before adding member',
    update_member: 'Before editing member',
    deactivate_member: 'Before deactivating member',
    reactivate_member: 'Before reactivating member',
    generate_monthly_schedule: 'Before generating schedule',
    toggle_schedule_exclusion: 'Before toggling exclusion',
    toggle_schedule_event: 'Before toggling event',
    toggle_schedule_ebt: 'Before toggling EBT',
    toggle_schedule_split_class: 'Before toggling split class',
    toggle_schedule_splitClass: 'Before toggling split class',
    set_schedule_event_name: 'Before updating event name',
    update_schedule_split_type: 'Before updating split type',
    update_schedule_leader_count: 'Before updating leader count',
    generate_monthly_assignments: 'Before auto-generating assignments',
    adjust_assignment: 'Before replacing member',
    unassign_member: 'Before unassigning member',
    assign_to_vacant_slot: 'Before assigning to vacant slot',
    create_assignment_group: 'Before creating assignment group',
    delete_assignments_by_date: 'Before clearing daily assignments',
    delete_monthly_assignments: 'Before clearing monthly assignments',
  },
};

function formatHistoryAction(action) {
  if (action.startsWith('restore_backup:#')) {
    const targetId = action.slice('restore_backup:#'.length);
    return currentLang === 'ja'
      ? `版 #${targetId} へ復元する直前のバックアップ`
      : `Auto-backup before restoring #${targetId}`;
  }
  const match = action.match(/^([a-zA-Z0-9_]+)(?:\s*\((.+)\))?$/);
  if (match) {
    const base = match[1];
    const detail = match[2];
    const label = HISTORY_ACTION_LABELS[currentLang]?.[base] || base;
    return detail ? `${label} (${detail})` : label;
  }
  return action;
}

function formatHistoryDate(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(currentLang === 'ja' ? 'ja-JP' : 'en-US', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

async function openHistoryDialog() {
  const dialog = document.getElementById('history-dialog');
  if (!dialog) return;
  dialog.showModal();
  await loadHistoryList();
}

async function loadHistoryList() {
  const container = document.getElementById('history-list');
  if (!container) return;
  container.textContent = '...';
  try {
    const data = await api.get('/api/history?limit=50');
    const entries = data.entries || [];
    if (entries.length === 0) {
      container.innerHTML = `<p class="history-empty">${escapeHtml(t('historyEmpty'))}</p>`;
      return;
    }

    container.innerHTML = '';
    for (const entry of entries) {
      const row = document.createElement('div');
      row.className = 'history-item';

      const info = document.createElement('div');
      info.className = 'history-item-info';

      const title = document.createElement('div');
      title.className = 'history-item-title';
      const sourceLabel = entry.source === 'mcp' ? 'iPhone' : 'Web';
      const actionLabel = formatHistoryAction(entry.action);
      title.innerHTML = `<strong>#${entry.id}</strong> ${escapeHtml(actionLabel)} <span class="history-source-badge">${sourceLabel}</span>`;

      const meta = document.createElement('div');
      meta.className = 'history-item-meta';
      const summaryText =
        currentLang === 'ja'
          ? `メンバー ${entry.summary.members}名 / 日程 ${entry.summary.schedules}日 / 割当 ${entry.summary.assignments}件`
          : `Members: ${entry.summary.members} / Schedules: ${entry.summary.schedules} / Assignments: ${entry.summary.assignments}`;
      meta.textContent = `${formatHistoryDate(entry.createdAt)} — ${summaryText}`;

      info.appendChild(title);
      info.appendChild(meta);

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn-secondary btn-small';
      btn.textContent = t('historyRestore');
      btn.addEventListener('click', () => restoreHistoryEntry(entry));

      row.appendChild(info);
      row.appendChild(btn);
      container.appendChild(row);
    }
  } catch (err) {
    container.textContent = err.message || 'Failed to load history';
  }
}

async function restoreHistoryEntry(entry) {
  const actionLabel = formatHistoryAction(entry.action);
  const confirmMsg = t('historyRestoreConfirm')
    .replace('{id}', String(entry.id))
    .replace('{action}', actionLabel);
  if (!confirm(confirmMsg)) return;

  try {
    const res = await api.post(`/api/history/${entry.id}/restore`, {});
    const doneMsg = t('historyRestored')
      .replace('{id}', String(res.restoredId))
      .replace('{backupId}', String(res.backupId));
    alert(doneMsg);
    await loadHistoryList();

    // 現在のアクティブ画面を再読み込みして復元結果を反映する
    const activePage = document.querySelector('.nav-btn.active')?.dataset.page;
    if (activePage === 'members') loadMembers();
    else if (activePage === 'schedules') loadSchedules();
    else if (activePage === 'assignments') loadAssignments();
  } catch (err) {
    alert(err.message || 'Restore failed');
  }
}

document.getElementById('btn-open-history')?.addEventListener('click', openHistoryDialog);
document.getElementById('btn-close-history')?.addEventListener('click', () => {
  document.getElementById('history-dialog')?.close();
});
