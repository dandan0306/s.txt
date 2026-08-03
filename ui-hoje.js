// ============================================================
// S.txt — Aba Hoje
// ============================================================

const STXTHoje = (function () {
  const container = document.getElementById('hoje-content');

  async function render() {
    const todayStr = STXT.todayStr();
    const view = await STXTApp.getTodayView(STXT.store, todayStr);
    container.innerHTML = '';

    // --- Avisos de prioridade ---
    container.appendChild(sectionLabel('avisos'));
    if (view.avisos.length === 0) {
      container.appendChild(emptyState('nada urgente se aproximando por enquanto'));
    } else {
      view.avisos.forEach(a => {
        const el = document.createElement('div');
        el.className = 'occ-row';
        const diasTxt = a.daysRemaining === 1 ? 'é amanhã' : `faltam ${a.daysRemaining} dias`;
        el.innerHTML = `
          <span class="priority-dot" data-p="${a.priority}"></span>
          <span class="occ-name">${STXT.escapeHtml(a.name)}</span>
          <span class="occ-time mono">${diasTxt}</span>
        `;
        el.style.cursor = 'pointer';
        el.addEventListener('click', () => STXTCalendar.openDay(a.occurrenceDate));
        container.appendChild(el);
      });
    }

    // --- Atividades do dia ---
    container.appendChild(sectionLabel('atividades de hoje'));
    if (view.atividades.length === 0) {
      container.appendChild(emptyState('hoje tá livre — nenhuma atividade marcada'));
    } else {
      view.atividades.forEach(o => {
        container.appendChild(STXT.renderOccurrenceRow(o, () => STXTCalendar.openDay(todayStr)));
      });
    }

    // --- Lembretes do dia ---
    container.appendChild(sectionLabel('lembretes de hoje'));
    if (view.lembretes.length === 0) {
      container.appendChild(emptyState('nenhum lembrete pra hoje'));
    } else {
      view.lembretes.forEach(o => {
        container.appendChild(STXT.renderOccurrenceRow(o, () => STXTCalendar.openDay(todayStr)));
      });
    }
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
