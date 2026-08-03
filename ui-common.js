// ============================================================
// S.txt — Utilitários compartilhados entre as telas
// ============================================================

const STXT = (function () {
  const store = STXTIndexedDBStore.createIndexedDBStore();

  const WEEKDAYS_SHORT = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sab'];
  const WEEKDAYS_FULL = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];
  const MONTHS_FULL = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

  const PRIORITY_LABELS = { alta: 'Alta', media: 'Média', baixa: 'Baixa', nenhuma: 'Nenhuma' };

  function todayStr() {
    return STXTOccurrences.toDateStr(new Date());
  }

  // Qualquer mês antes do atual é histórico: só leitura, não aceita
  // novos compromissos nem edição/exclusão. (O calendário permite
  // navegar livremente por vários meses pra trás, não só o anterior.)
  function isInPastMonth(dateStr) {
    const today = new Date();
    const currentMonthStart = STXTOccurrences.toDateStr(new Date(today.getFullYear(), today.getMonth(), 1));
    return dateStr < currentMonthStart;
  }

  function formatDayMonth(dateStr) {
    const d = STXTOccurrences.fromDateStr(dateStr);
    return `${d.getDate()} de ${MONTHS_FULL[d.getMonth()]}`;
  }

  function formatWeekdayDayMonth(dateStr) {
    const d = STXTOccurrences.fromDateStr(dateStr);
    return `${WEEKDAYS_FULL[d.getDay()]}, ${d.getDate()} de ${MONTHS_FULL[d.getMonth()]}`;
  }

  function formatTime(time) {
    if (!time || !time.start) return null;
    const s = STXTParser.formatTime(time.start);
    if (time.end) return `${s} – ${STXTParser.formatTime(time.end)}`;
    return s;
  }

  function priorityLabel(p) {
    return PRIORITY_LABELS[p] || null;
  }

  // Cria o elemento de uma linha de ocorrência (usado em Hoje, Página do Dia, Prioridades)
  function renderOccurrenceRow(occ, onClick) {
    const row = document.createElement('button');
    row.className = 'occ-row';
    row.type = 'button';

    let dotHtml = '';
    if (occ.priority && occ.priority !== 'nenhuma') {
      dotHtml = `<span class="priority-dot" data-p="${occ.priority}"></span>`;
    }

    const timeHtml = occ.type === 'atividade' && occ.time
      ? `<span class="occ-time mono">${formatTime(occ.time)}</span>`
      : occ.type === 'lembrete'
        ? `<span class="occ-time mono occ-time-reminder">lembrete</span>`
        : '';

    row.innerHTML = `
      ${timeHtml}
      <span class="occ-name">${escapeHtml(occ.name || '(sem nome)')}</span>
      ${dotHtml}
    `;
    if (onClick) row.addEventListener('click', () => onClick(occ));
    return row;
  }

  function escapeHtml(str) {
    const div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
  }

  function clear(el) {
    while (el.firstChild) el.removeChild(el.firstChild);
  }

  return {
    store,
    WEEKDAYS_SHORT, WEEKDAYS_FULL, MONTHS_FULL, PRIORITY_LABELS,
    todayStr, isInPastMonth, formatDayMonth, formatWeekdayDayMonth, formatTime, priorityLabel,
    renderOccurrenceRow, escapeHtml, clear,
  };
})();
