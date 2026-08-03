// ============================================================
// S.txt — Aba Calendário
// ============================================================
// Comportamento inspirado no app Calendário nativo do iPhone:
// os meses ficam em scroll vertical contínuo. Ao tocar num dia,
// o mês desaparece dando lugar a uma faixa só com a semana daquele
// dia (dia marcado com círculo cheio), e a agenda do dia sobe
// ocupando a tela — como uma linha do tempo por hora. Um botão
// "‹ nome do mês" volta pra grade completa.

const STXTCalendar = (function () {
  const monthsContainer = document.getElementById('calendar-months');
  const searchWrap = document.getElementById('calendar-search-wrap');
  const weekdayRowEl = document.getElementById('weekday-row');
  const backRow = document.getElementById('cal-back-row');
  const backBtn = document.getElementById('cal-back-btn');
  const backLabel = document.getElementById('cal-back-label');
  const weekStripEl = document.getElementById('calendar-week-strip');
  const dayView = document.getElementById('calendar-day-view');
  const dayViewContent = document.getElementById('day-view-content');

  const HOUR_PX = 60;

  let priorityByDay = {};
  let searchMatchDays = new Set();
  let monthsWindow = [];
  let dayViewOpen = false;
  let selectedDate = null;
  let lastAnimatedDate = null;
  let savedScrollTop = 0;

  buildWeekdayHeader();
  buildMonthsWindow();
  backBtn.addEventListener('click', closeDayView);

  function buildWeekdayHeader() {
    weekdayRowEl.innerHTML = '';
    STXT.WEEKDAYS_SHORT.forEach(w => {
      const s = document.createElement('span');
      s.textContent = w;
      weekdayRowEl.appendChild(s);
    });
  }

  function buildMonthsWindow() {
    const today = new Date();
    monthsWindow = [];
    for (let i = -1; i <= 1; i++) {
      const d = new Date(today.getFullYear(), today.getMonth() + i, 1);
      monthsWindow.push({ year: d.getFullYear(), month: d.getMonth() });
    }
  }

  function monthRangeStrs(year, month) {
    const start = STXTOccurrences.toDateStr(new Date(year, month, 1));
    const end = STXTOccurrences.toDateStr(new Date(year, month + 1, 0));
    return [start, end];
  }

  function windowRangeStrs() {
    const first = monthsWindow[0];
    const last = monthsWindow[monthsWindow.length - 1];
    const [start] = monthRangeStrs(first.year, first.month);
    const [, end] = monthRangeStrs(last.year, last.month);
    return [start, end];
  }

  async function render() {
    buildMonthsWindow();
    renderSearchBox();
    const [start, end] = windowRangeStrs();
    priorityByDay = await STXTApp.getPriorityByDay(STXT.store, start, end);
    renderMonths();
    if (dayViewOpen) {
      await renderWeekStrip(selectedDate);
      await renderDayView(selectedDate, false);
    }
  }

  function renderSearchBox() {
    if (searchWrap.childElementCount > 0) return;
    searchWrap.innerHTML = `
      <div class="search-wrap">
        <input type="text" class="search-input" id="calendar-search" placeholder="buscar atividade ou lembrete...">
        <div class="search-results" id="search-results"></div>
      </div>
    `;
    document.getElementById('calendar-search').addEventListener('input', onSearchInput);
  }

  async function onSearchInput(e) {
    const q = e.target.value.trim();
    const resultsEl = document.getElementById('search-results');
    if (!q) {
      searchMatchDays = new Set();
      resultsEl.innerHTML = '';
      renderMonths();
      return;
    }
    const [rangeStart, rangeEnd] = windowRangeStrs();
    const results = await STXTApp.search(STXT.store, q, rangeStart, rangeEnd);
    searchMatchDays = new Set(results.map(r => r.occurrenceDate));
    resultsEl.innerHTML = '';
    if (results.length === 0) {
      resultsEl.innerHTML = `<div class="empty-state">nenhum resultado</div>`;
    } else {
      results.slice(0, 20).forEach(r => {
        resultsEl.appendChild(STXT.renderOccurrenceRow(r, () => openDay(r.occurrenceDate)));
      });
    }
    renderMonths();
  }

  // ------------------------------------------------------------
  // Grade dos meses (scroll vertical contínuo)
  // ------------------------------------------------------------

  function renderMonths() {
    monthsContainer.innerHTML = '';
    const todayStr = STXT.todayStr();

    monthsWindow.forEach(({ year, month }) => {
      const block = document.createElement('div');
      block.className = 'month-block';

      const title = document.createElement('h2');
      title.className = 'month-block-title';
      title.textContent = STXT.MONTHS_FULL[month];
      block.appendChild(title);

      const grid = document.createElement('div');
      grid.className = 'day-grid';

      const firstDay = new Date(year, month, 1);
      const startOffset = firstDay.getDay();
      const daysInMonth = new Date(year, month + 1, 0).getDate();

      for (let i = 0; i < startOffset; i++) {
        const empty = document.createElement('div');
        empty.className = 'day-cell empty';
        grid.appendChild(empty);
      }

      for (let day = 1; day <= daysInMonth; day++) {
        const dateStr = STXTOccurrences.toDateStr(new Date(year, month, day));
        grid.appendChild(buildDayCell(day, dateStr, dateStr === todayStr, false));
      }

      block.appendChild(grid);
      monthsContainer.appendChild(block);
    });
  }

  function buildDayCell(dayNum, dateStr, isToday, isSelected) {
    const cell = document.createElement('button');
    cell.type = 'button';
    cell.className = 'day-cell';
    if (isToday) cell.classList.add('today');
    if (isSelected) cell.classList.add('selected');
    if (searchMatchDays.has(dateStr)) cell.classList.add('has-match');

    const hasItems = priorityByDay[dateStr] && priorityByDay[dateStr].length > 0;
    const dotHtml = hasItems ? `<span class="day-dot"></span>` : '';
    cell.innerHTML = `<span>${dayNum}</span>${dotHtml}`;
    cell.addEventListener('click', () => openDay(dateStr));
    return cell;
  }

  // ------------------------------------------------------------
  // Faixa de semana (mês colapsado, com o dia selecionado)
  // ------------------------------------------------------------

  async function renderWeekStrip(dateStr) {
    const d = STXTOccurrences.fromDateStr(dateStr);
    const sunday = new Date(d);
    sunday.setDate(d.getDate() - d.getDay());

    const weekDates = [];
    for (let i = 0; i < 7; i++) {
      const wd = new Date(sunday);
      wd.setDate(sunday.getDate() + i);
      weekDates.push(wd);
    }
    const weekStart = STXTOccurrences.toDateStr(weekDates[0]);
    const weekEnd = STXTOccurrences.toDateStr(weekDates[6]);
    const weekPriority = await STXTApp.getPriorityByDay(STXT.store, weekStart, weekEnd);

    weekStripEl.innerHTML = '';
    weekStripEl.classList.remove('week-strip-exit');
    const todayStr = STXT.todayStr();

    weekDates.forEach(wd => {
      const wdStr = STXTOccurrences.toDateStr(wd);
      const cell = document.createElement('button');
      cell.type = 'button';
      cell.className = 'day-cell';
      if (wdStr === todayStr) cell.classList.add('today');
      if (wdStr === dateStr) cell.classList.add('selected');
      const hasItems = weekPriority[wdStr] && weekPriority[wdStr].length > 0;
      cell.innerHTML = `<span>${wd.getDate()}</span>${hasItems ? '<span class="day-dot"></span>' : ''}`;
      cell.addEventListener('click', () => openDay(wdStr));
      weekStripEl.appendChild(cell);
    });
  }

  // ------------------------------------------------------------
  // Abrir / fechar o painel do dia
  // ------------------------------------------------------------

  // Chamado de fora (Hoje, Prioridades, busca) ou por um toque num
  // dia. Troca pra aba Calendário se necessário.
  function openDay(dateStr) {
    const screen = document.getElementById('screen-calendario');
    const cameFromOtherTab = screen.hidden;
    selectedDate = dateStr;

    if (cameFromOtherTab) {
      // Já prepara o estado "dia aberto" (sem animação de colapso —
      // o mês nem estava visível) antes de trocar de aba; a troca de
      // aba dispara render(), que preenche a faixa de semana e o dia.
      dayViewOpen = true;
      monthsContainer.hidden = true;
      monthsContainer.classList.remove('cal-collapsing');
      weekStripEl.hidden = false;
      dayView.hidden = false;
      const d = STXTOccurrences.fromDateStr(dateStr);
      backRow.hidden = false;
      backLabel.textContent = STXT.MONTHS_FULL[d.getMonth()];
      if (window.STXTSwitchTab) window.STXTSwitchTab('calendario');
      return;
    }

    if (!dayViewOpen) {
      transitionToDay(dateStr);
    } else {
      renderWeekStrip(dateStr);
      renderDayView(dateStr, true);
    }
  }

  function transitionToDay(dateStr) {
    savedScrollTop = monthsContainer.scrollTop;
    dayViewOpen = true;

    const d = STXTOccurrences.fromDateStr(dateStr);
    backRow.hidden = false;
    backLabel.textContent = STXT.MONTHS_FULL[d.getMonth()];

    monthsContainer.classList.add('cal-collapsing');
    setTimeout(() => {
      if (!dayViewOpen) return; // usuário já voltou antes do timeout
      monthsContainer.hidden = true;
      monthsContainer.classList.remove('cal-collapsing');
      weekStripEl.hidden = false;
      dayView.hidden = false;
      renderWeekStrip(dateStr);
      renderDayView(dateStr, true);
    }, 200);
  }

  function closeDayView() {
    dayViewOpen = false;
    dayView.classList.add('day-view-exit');
    weekStripEl.classList.add('week-strip-exit');
    setTimeout(() => {
      dayView.hidden = true;
      dayView.classList.remove('day-view-exit');
      weekStripEl.hidden = true;
      weekStripEl.classList.remove('week-strip-exit');
      backRow.hidden = true;
      monthsContainer.hidden = false;
      monthsContainer.scrollTop = savedScrollTop;
      renderMonths();
    }, 220);
  }

  // ------------------------------------------------------------
  // Painel do dia: linha do tempo por hora
  // ------------------------------------------------------------

  async function renderDayView(dateStr, animateEntrance) {
    const occs = await STXTApp.getDay(STXT.store, dateStr);
    const readOnly = STXT.isInPastMonth(dateStr);
    const withTime = occs.filter(o => o.type === 'atividade' && o.time && o.time.start);
    const allDay = occs.filter(o => !(o.type === 'atividade' && o.time && o.time.start));

    dayViewContent.innerHTML = '';

    const header = document.createElement('h1');
    header.className = 'day-view-header';
    header.textContent = STXT.formatWeekdayDayMonth(dateStr);
    dayViewContent.appendChild(header);

    if (readOnly) {
      const ro = document.createElement('div');
      ro.className = 'eyebrow day-view-readonly';
      ro.textContent = 'histórico — somente leitura';
      dayViewContent.appendChild(ro);
    }

    if (allDay.length > 0) {
      const section = document.createElement('div');
      section.className = 'allday-section';
      allDay.forEach(o => {
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = 'allday-chip';
        const dot = o.priority && o.priority !== 'nenhuma'
          ? `<span class="priority-dot" data-p="${o.priority}"></span>` : '';
        const tag = o.type === 'lembrete' ? '<span class="occ-time mono occ-time-reminder">lembrete</span>' : '';
        chip.innerHTML = `${tag}<span class="occ-name">${STXT.escapeHtml(o.name || '(sem nome)')}</span>${dot}`;
        if (!readOnly) chip.addEventListener('click', () => renderEditor(o, dateStr));
        section.appendChild(chip);
      });
      dayViewContent.appendChild(section);
    }

    const hourGrid = document.createElement('div');
    hourGrid.className = 'hour-grid';
    hourGrid.style.height = (24 * HOUR_PX) + 'px';

    for (let h = 0; h < 24; h++) {
      const row = document.createElement('div');
      row.className = 'hour-row';
      row.innerHTML = `<span class="hour-label mono">${String(h).padStart(2, '0')}:00</span>`;
      hourGrid.appendChild(row);
    }

    withTime.forEach(o => {
      const startMin = o.time.start.hour * 60 + o.time.start.minute;
      const endMin = o.time.end ? (o.time.end.hour * 60 + o.time.end.minute) : (startMin + 45);
      const block = document.createElement('div');
      block.className = 'hour-block';
      if (o.priority && o.priority !== 'nenhuma') block.dataset.priority = o.priority;
      block.style.top = (startMin / 60 * HOUR_PX) + 'px';
      block.style.height = Math.max((endMin - startMin) / 60 * HOUR_PX, 22) + 'px';
      block.innerHTML = `<span class="hb-time mono">${STXT.formatTime(o.time)}</span>${STXT.escapeHtml(o.name || '(sem nome)')}`;
      if (!readOnly) block.addEventListener('click', () => renderEditor(o, dateStr));
      hourGrid.appendChild(block);
    });

    let nowMin = null;
    if (dateStr === STXT.todayStr()) {
      const now = new Date();
      nowMin = now.getHours() * 60 + now.getMinutes();
      const line = document.createElement('div');
      line.className = 'now-line';
      line.style.top = (nowMin / 60 * HOUR_PX) + 'px';
      line.dataset.time = String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0');
      hourGrid.appendChild(line);
    }

    dayViewContent.appendChild(hourGrid);

    const editorSlot = document.createElement('div');
    editorSlot.id = 'day-editor-slot';
    dayViewContent.appendChild(editorSlot);

    if (animateEntrance && dateStr !== lastAnimatedDate) {
      dayView.classList.remove('replay-in');
      void dayView.offsetWidth; // força reflow pra poder reiniciar a animação
      dayView.classList.add('replay-in');
    }
    lastAnimatedDate = dateStr;

    // rola pra mostrar o horário atual (hoje) ou por volta das 7h
    const scrollTarget = Math.max((nowMin !== null ? nowMin : 7 * 60) / 60 * HOUR_PX - 160, 0);
    dayView.scrollTop = scrollTarget;
  }

  function renderEditor(occ, dateStr) {
    const slot = document.getElementById('day-editor-slot');
    if (!slot) return;
    slot.innerHTML = '';
    const panel = document.createElement('div');
    panel.className = 'day-editor';
    buildEditPanel(panel, occ, dateStr);
    slot.appendChild(panel);
    slot.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  function buildEditPanel(panel, occ, dateStr) {
    panel.innerHTML = `
      <div class="field-row">
        <label>nome</label>
        <input type="text" class="edit-name" value="${STXT.escapeHtml(occ.name || '')}">
      </div>
      ${occ.type === 'atividade' ? `
      <div class="field-row">
        <label>horário (ex: 19h ou 09h às 18h)</label>
        <input type="text" class="edit-time" value="${STXT.formatTime(occ.time) || ''}">
      </div>` : ''}
      <div class="priority-picker" id="edit-priority-picker"></div>
      ${occ.isRecurring ? `
      <div class="eyebrow">essa atividade se repete — quer mudar só hoje ou daqui pra frente?</div>
      <div class="scope-picker" id="edit-scope-picker">
        <button type="button" class="btn scope-opt selected" data-scope="single">só este dia</button>
        <button type="button" class="btn scope-opt" data-scope="future">este e os próximos</button>
      </div>` : ''}
      <div class="btn-row">
        <button type="button" class="btn btn-danger edit-delete">excluir</button>
        <button type="button" class="btn btn-primary edit-save">salvar</button>
      </div>
    `;

    let priority = occ.priority || 'nenhuma';
    const picker = panel.querySelector('#edit-priority-picker');
    ['nenhuma', 'baixa', 'media', 'alta'].forEach(p => {
      const opt = document.createElement('button');
      opt.type = 'button';
      opt.className = 'priority-option' + (priority === p ? ' selected' : '');
      opt.dataset.p = p;
      opt.innerHTML = (p !== 'nenhuma' ? `<span class="priority-dot" data-p="${p}"></span>` : '') + STXT.priorityLabel(p);
      opt.addEventListener('click', () => {
        priority = p;
        picker.querySelectorAll('.priority-option').forEach(o => o.classList.remove('selected'));
        opt.classList.add('selected');
      });
      picker.appendChild(opt);
    });

    let scope = 'single';
    const scopePicker = panel.querySelector('#edit-scope-picker');
    if (scopePicker) {
      scopePicker.querySelectorAll('.scope-opt').forEach(btn => {
        btn.addEventListener('click', () => {
          scope = btn.dataset.scope;
          scopePicker.querySelectorAll('.scope-opt').forEach(b => b.classList.remove('selected'));
          btn.classList.add('selected');
        });
      });
    }

    panel.querySelector('.edit-save').addEventListener('click', async () => {
      const name = panel.querySelector('.edit-name').value.trim();
      const fields = { name, priority };
      if (occ.type === 'atividade') {
        const timeVal = panel.querySelector('.edit-time').value.trim();
        const t = STXTParser.extractTimeRange(STXTParser.normalize(timeVal)) || STXTParser.extractSingleTime(STXTParser.normalize(timeVal));
        if (t) fields.time = t.end ? { start: t.start, end: t.end } : { start: t.start };
      }

      if (occ.isRecurring) {
        await STXTApp.editOccurrence(STXT.store, occ.seriesId, dateStr, fields, scope);
      } else {
        await STXTApp.editRecord(STXT.store, occ.recordId, fields);
      }
      await renderDayView(dateStr, false);
      if (window.STXTOnDataChanged) window.STXTOnDataChanged();
    });

    panel.querySelector('.edit-delete').addEventListener('click', async () => {
      if (occ.isRecurring) {
        await STXTApp.deleteOccurrence(STXT.store, occ.seriesId, dateStr, scope);
      } else {
        await STXTApp.deleteRecord(STXT.store, occ.recordId);
      }
      await renderDayView(dateStr, false);
      if (window.STXTOnDataChanged) window.STXTOnDataChanged();
    });
  }

  return { render, openDay };
})();
