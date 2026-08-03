// ============================================================
// S.txt — Aba Prioridades
// ============================================================

const STXTPrioridades = (function () {
  const container = document.getElementById('prioridades-content');

  function monthRangeStrs(year, month) {
    const start = STXTOccurrences.toDateStr(new Date(year, month, 1));
    const end = STXTOccurrences.toDateStr(new Date(year, month + 1, 0));
    return [start, end];
  }

  async function render() {
    const today = new Date();
    const rangeStart = STXT.todayStr();
    const [, rangeEnd] = monthRangeStrs(today.getFullYear(), today.getMonth() + 1);

    const items = await STXTApp.getPriorityView(STXT.store, rangeStart, rangeEnd);
    container.innerHTML = '';
    container.appendChild(sectionLabel('prioridades do trimestre'));

    if (items.length === 0) {
      container.appendChild(emptyState('nenhuma atividade com prioridade definida'));
      return;
    }

    let lastDate = null;
    items.forEach(o => {
      if (o.occurrenceDate !== lastDate) {
        lastDate = o.occurrenceDate;
        const label = document.createElement('div');
        label.className = 'occ-group-label';
        label.style.marginTop = '20px';
        label.textContent = STXT.formatDayMonth(o.occurrenceDate);
        container.appendChild(label);
      }
      container.appendChild(STXT.renderOccurrenceRow(o, () => STXTCalendar.openDay(o.occurrenceDate)));
    });
  }

  function sectionLabel(text) {
    const el = document.createElement('div');
    el.className = 'occ-group-label';
    el.textContent = text;
    return el;
  }
  function emptyState(text) {
    const el = document.createElement('div');
    el.className = 'empty-state';
    el.textContent = text;
    return el;
  }

  return { render };
})();
