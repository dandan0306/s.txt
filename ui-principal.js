// ============================================================
// S.txt — Aba Principal (fluxo do terminal de comando)
// ============================================================

const STXTPrincipal = (function () {
  const input = document.getElementById('command-input');
  const ordemBtn = document.getElementById('command-send-ordem');
  const lembreteBtn = document.getElementById('command-send-lembrete');
  const outputStack = document.getElementById('output-stack');

  function autoGrow() {
    input.style.height = 'auto';
    input.style.height = Math.min(input.scrollHeight, 160) + 'px';
    const ready = input.value.trim().length > 0;
    ordemBtn.classList.toggle('ready', ready);
    lembreteBtn.classList.toggle('ready', ready);
  }

  function init() {
    input.addEventListener('input', autoGrow);
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        submitOrdem(); // Enter sozinho manda como ordem (o caso mais comum);
                        // pra marcar lembrete, usa o botão dedicado.
      }
    });
    ordemBtn.addEventListener('click', submitOrdem);
    lembreteBtn.addEventListener('click', submitLembrete);
  }

  function takeInputText() {
    const text = input.value.trim();
    if (!text) return null;
    input.value = '';
    autoGrow();
    return text;
  }

  // "mandar ordem": cadastra atividade OU executa comando de edição
  // ("excluir X", "mudar horário de Y"...) — tudo que não é lembrete.
  function submitOrdem() {
    const text = takeInputText();
    if (!text) return;
    const refDate = new Date();

    const editCmd = STXTEditCommands.parseEditCommand(text, refDate);
    if (editCmd) {
      renderEditCommandBlock(editCmd, refDate);
      return;
    }

    const drafts = STXTApp.interpretMessage(text, refDate, 'atividade');
    drafts.forEach(draft => renderDraftBlock(draft, refDate));
  }

  // "marcar lembrete": sempre cadastra como lembrete, direto — não
  // precisa mais escrever a palavra "lembrete" no texto.
  function submitLembrete() {
    const text = takeInputText();
    if (!text) return;
    const refDate = new Date();

    const drafts = STXTApp.interpretMessage(text, refDate, 'lembrete');
    drafts.forEach(draft => renderDraftBlock(draft, refDate));
  }

  // Mensagem/rótulos de ambiguidade de data — reaproveitados no
  // cadastro e nos comandos de edição, já que os dois usam o mesmo
  // mecanismo de "escolha entre estas datas".
  function ambiguityMessage(kind, name) {
    if (kind === 'weekday-que-vem') {
      return `"que vem" pode significar duas coisas${name ? `, pra "${name}"` : ''} — me ajuda a escolher qual data?`;
    }
    return `Esse dia cai em mais de um mês${name ? `, pra "${name}"` : ' aqui na tela'} — me ajuda a escolher qual você quis dizer?`;
  }

  function ambiguityChipLabel(opt, index, kind) {
    const base = STXT.formatDayMonth(opt);
    if (kind === 'weekday-que-vem') {
      return `${base} ${index === 0 ? '(essa semana)' : '(semana seguinte)'}`;
    }
    return base;
  }

  // Botão pra sair de um bloco que está esperando alguma escolha do
  // usuário (data ambígua, campo faltando, qual registro é...). Sem
  // isso, um comando que o sistema não consegue completar sozinho
  // fica preso pedindo a mesma coisa pra sempre, sem jeito de sair.
  function appendDiscardRow(block) {
    const row = document.createElement('div');
    row.className = 'btn-row';
    row.style.marginTop = '12px';
    const discardBtn = document.createElement('button');
    discardBtn.className = 'btn btn-ghost';
    discardBtn.textContent = 'descartar';
    discardBtn.addEventListener('click', () => block.remove());
    row.appendChild(discardBtn);
    block.appendChild(row);
  }

  function describeDays(days) {
    const names = [...days].sort().map(d => STXT.WEEKDAYS_FULL[d]);
    if (names.length === 1) return names[0];
    if (names.length === 2) return `${names[0]} e ${names[1]}`;
    return names.slice(0, -1).join(', ') + ' e ' + names[names.length - 1];
  }

  function filterOptsForAction(action) {
    if (action === 'remove-weekdays') return { type: 'atividade', onlyRecurring: true };
    if (action === 'edit-time') return { type: 'atividade' };
    return {};
  }

  function describeCommand(cmd, record) {
    switch (cmd.action) {
      case 'remove-weekdays':
        return `Quer que eu tire "${record.name}" ${cmd.days.length > 1 ? 'dos' : 'do'} dia${cmd.days.length > 1 ? 's' : ''} de ${describeDays(cmd.days)}? Nos outros dias continua tudo igual.`;
      case 'remove-occurrence':
        return `Quer que eu apague só "${record.name}" de ${STXT.formatDayMonth(cmd.resolvedDate)}? O resto da agenda fica intacto.`;
      case 'end-series':
        return `Quer que eu pare "${record.name}" a partir de ${STXT.formatDayMonth(cmd.resolvedDate)}? Antes dessa data continua tudo como está.`;
      case 'remove-all':
        return `Quer mesmo apagar "${record.name}" de vez? Essa eu não consigo desfazer depois.`;
      case 'rename':
        return `Quer que eu troque o nome de "${record.name}" para "${cmd.newName}"?`;
      case 'edit-time':
        if (cmd.days && cmd.days.length > 0) {
          return `Quer que eu mude o horário de "${record.name}" ${cmd.days.length > 1 ? 'nos dias de' : 'no dia de'} ${describeDays(cmd.days)} para ${STXT.formatTime(cmd.newTime)}? Nos outros dias continua no horário de antes.`;
        }
        return `Quer que eu mude o horário de "${record.name}" para ${STXT.formatTime(cmd.newTime)}?`;
      case 'edit-priority':
        return `Quer que eu mude a prioridade de "${record.name}" para ${STXT.priorityLabel(cmd.newPriority)}?`;
      default:
        return 'Confirma essa alteração?';
    }
  }

  async function renderEditCommandBlock(cmd, refDate) {
    const block = document.createElement('div');
    block.className = 'output-block';
    block.setAttribute('data-state', 'warn');
    outputStack.prepend(block);
    block.innerHTML = `<div class="output-label">verificando...</div>`;

    if (cmd.invalidValue) {
      showEditError(block, 'Acho que não entendi direito o novo valor. Pode tentar escrever de novo, com mais detalhe?');
      return;
    }

    const filterOpts = filterOptsForAction(cmd.action);
    const matches = await STXTApp.findMatchingRecords(STXT.store, cmd.targetPhrase, filterOpts);

    if (matches.length === 0) {
      showEditError(block, `Não achei nada parecido com "${cmd.targetPhrase}" na sua agenda. Confere o nome pra mim?`);
      return;
    }

    if (matches.length === 1) {
      await proceedWithRecord(block, cmd, matches[0], refDate);
      return;
    }

    // Ambiguidade: mais de uma atividade com nome parecido
    block.setAttribute('data-state', 'warn');
    block.innerHTML = `<div class="output-label">qual delas?</div><div class="output-note">Achei mais de uma coisa parecida com "${cmd.targetPhrase}". Qual você quis dizer?</div>`;
    const chips = document.createElement('div');
    chips.className = 'option-chips';
    matches.forEach(m => {
      const chip = document.createElement('button');
      chip.className = 'option-chip';
      chip.type = 'button';
      chip.textContent = m.name;
      chip.addEventListener('click', () => proceedWithRecord(block, cmd, m, refDate));
      chips.appendChild(chip);
    });
    block.appendChild(chips);
    appendDiscardRow(block);
  }

  async function proceedWithRecord(block, cmd, record, refDate) {
    // Ações que precisam de uma data resolvida antes de confirmar
    if (cmd.action === 'remove-occurrence') {
      if (cmd.dateInvalid) {
        showEditError(block, `Acho que não existe esse dia. Pode me dizer a data certinha de "${record.name}" que você quer apagar?`);
        return;
      }
      const resolved = STXTApp.resolveCommandDate(cmd.dateInfo, refDate);
      if (resolved.invalid) {
        showEditError(block, 'Essa data não existe. Pode tentar de novo?');
        return;
      }
      if (resolved.ambiguousOptions) {
        showDateAmbiguity(block, cmd, record, resolved.ambiguousOptions, resolved.ambiguousKind, refDate);
        return;
      }
      cmd = { ...cmd, resolvedDate: resolved.resolvedDate };
    }
    if (cmd.action === 'end-series') {
      if (cmd.invalidValue || !cmd.fromDateInfo) {
        showEditError(block, `Não peguei a partir de quando parar "${record.name}". Pode repetir com uma data mais clara?`);
        return;
      }
      const resolved = STXTApp.resolveCommandDate(cmd.fromDateInfo, refDate);
      if (resolved.invalid) {
        showEditError(block, 'Essa data não existe. Pode tentar de novo?');
        return;
      }
      if (resolved.ambiguousOptions) {
        showDateAmbiguity(block, cmd, record, resolved.ambiguousOptions, resolved.ambiguousKind, refDate);
        return;
      }
      cmd = { ...cmd, resolvedDate: resolved.resolvedDate };
    }

    showConfirmation(block, cmd, record);
  }

  function showDateAmbiguity(block, cmd, record, options, ambiguousKind, refDate) {
    block.setAttribute('data-state', 'warn');
    block.innerHTML = `<div class="output-label">${ambiguousKind === 'weekday-que-vem' ? 'qual sexta?' : 'qual mês?'}</div><div class="output-note">${STXT.escapeHtml(ambiguityMessage(ambiguousKind, record.name))}</div>`;
    const chips = document.createElement('div');
    chips.className = 'option-chips';
    options.forEach((opt, i) => {
      const chip = document.createElement('button');
      chip.className = 'option-chip';
      chip.type = 'button';
      chip.textContent = ambiguityChipLabel(opt, i, ambiguousKind);
      chip.addEventListener('click', () => {
        const updatedCmd = { ...cmd, resolvedDate: opt };
        showConfirmation(block, updatedCmd, record);
      });
      chips.appendChild(chip);
    });
    block.appendChild(chips);
    appendDiscardRow(block);
  }

  function showConfirmation(block, cmd, record) {
    block.setAttribute('data-state', 'warn');
    block.innerHTML = `<div class="output-label">confirma?</div><div class="output-note">${STXT.escapeHtml(describeCommand(cmd, record))}</div>`;
    const row = document.createElement('div');
    row.className = 'btn-row';
    row.style.marginTop = '12px';
    const cancelBtn = document.createElement('button');
    cancelBtn.className = 'btn btn-ghost';
    cancelBtn.textContent = 'deixa como está';
    cancelBtn.addEventListener('click', () => block.remove());
    const confirmBtn = document.createElement('button');
    confirmBtn.className = 'btn btn-primary';
    confirmBtn.textContent = 'pode fazer';
    confirmBtn.addEventListener('click', async () => {
      const result = await STXTApp.executeEditCommand(STXT.store, cmd, record);
      if (result.error) {
        showEditError(block, describeExecutionError(result.error, record));
        return;
      }
      block.setAttribute('data-state', 'ok');
      block.innerHTML = `<div class="output-label">feito</div><div class="output-note">Pronto, já ajustei "${STXT.escapeHtml(record.name)}" pra você.</div>`;
      if (window.STXTOnDataChanged) window.STXTOnDataChanged();
    });
    row.appendChild(cancelBtn);
    row.appendChild(confirmBtn);
    block.appendChild(row);
  }

  function describeExecutionError(error, record) {
    if (error === 'nao-recorrente') return `"${record.name}" não é uma atividade que se repete, então não tem dia da semana pra tirar dela.`;
    if (error === 'nao-compativel-semanal') return `"${record.name}" se repete de um jeito que não dá pra tirar dias da semana assim.`;
    if (error === 'ficaria-sem-nenhum-dia') return `Isso deixaria "${record.name}" sem nenhum dia pra acontecer. Prefere excluir ela inteira?`;
    if (error === 'sem-horario-aplicavel') return `"${record.name}" é um lembrete, não tem horário pra mudar.`;
    if (error === 'dias-nao-aplicavel') return `"${record.name}" não se repete nesses dias, então não tem o que mudar aí.`;
    return 'Não consegui fazer essa alteração. Pode tentar descrever de outro jeito?';
  }

  function showEditError(block, message) {
    block.setAttribute('data-state', 'error');
    block.innerHTML = `<div class="output-label">opa</div><div class="output-note">${STXT.escapeHtml(message)}</div>`;
  }

  // ------------------------------------------------------------
  // Cada rascunho vira um "output block" com seu próprio estado
  // (data resolvida, prioridade escolhida, conflitos, etc.)
  // ------------------------------------------------------------
  async function renderDraftBlock(draft, refDate) {
    const state = {
      draft,
      refDate,
      resolvedDate: null,
      dateAmbiguousOptions: null,
      dateAmbiguousKind: null,
      missingInputs: {}, // { horario: 'texto digitado' }
      priority: 'nenhuma',
      conflicts: [],
      nearby: [],
      saved: false,
    };

    const block = document.createElement('div');
    block.className = 'output-block';
    outputStack.prepend(block);

    // Resolve a data inicial, se possível
    resolveInitialDate(state);
    await refreshConflicts(state);
    renderBlock(block, state);
  }

  function resolveInitialDate(state) {
    const { draft, refDate } = state;
    if (draft.type === 'lembrete' && draft.missing.includes('data')) return;
    if (draft.type === 'atividade' && draft.missing.includes('data') && !draft.recurrence) return;

    const d = draft.date;
    if (!d) {
      if (draft.recurrence) {
        // Recorrência sem data inicial explícita (ex: "academia todos
        // os dias") — assume que começa hoje.
        state.resolvedDate = STXTOccurrences.toDateStr(refDate);
      }
      return;
    }

    if (d.kind === 'relative' || d.kind === 'relative-n') {
      state.resolvedDate = STXTOccurrences.toDateStr(d.date);
    } else if (d.kind === 'weekday-que-vem') {
      state.dateAmbiguousOptions = [STXTOccurrences.toDateStr(d.nearDate), STXTOccurrences.toDateStr(d.farDate)];
      state.dateAmbiguousKind = 'weekday-que-vem';
    } else if (d.kind === 'explicit') {
      const resolved = STXTApp.resolveExplicitDate(d.day, d.month, refDate);
      if (resolved) {
        state.resolvedDate = resolved;
      } else {
        state.draft.dateInvalid = { day: d.day, month: d.month, reason: 'dia-inexistente-no-ano' };
      }
    } else if (d.kind === 'day-only') {
      const r = STXTApp.resolveDayOnly(d.day, refDate);
      if (r.ambiguous) {
        state.dateAmbiguousOptions = r.options;
        state.dateAmbiguousKind = 'day-only';
      } else {
        state.resolvedDate = r.date;
      }
    }
  }

  async function refreshConflicts(state) {
    if (state.draft.type !== 'atividade') { state.conflicts = []; state.nearby = []; return; }
    if (!state.resolvedDate || !state.draft.time) { state.conflicts = []; state.nearby = []; return; }
    const result = await STXTApp.checkConflicts(STXT.store, {
      occurrenceDate: state.resolvedDate,
      time: state.draft.time,
    });
    state.conflicts = result.conflicts;
    state.nearby = result.nearby;
  }

  // ------------------------------------------------------------
  // Renderização do bloco (re-executada a cada mudança de estado)
  // ------------------------------------------------------------
  async function renderBlock(block, state) {
    const { draft } = state;

    if (state.saved) {
      block.setAttribute('data-state', 'ok');
      block.innerHTML = `
        <div class="output-label">anotado</div>
        <div class="output-summary-name">${STXT.escapeHtml(draft.name || '(sem nome)')}</div>
        <div class="output-note">Prontinho, já deixei ${draft.type === 'lembrete' ? 'o lembrete' : 'a atividade'} na sua agenda.</div>
      `;
      return;
    }

    const stillMissing = computeStillMissing(state);
    const hasAmbiguity = !!state.dateAmbiguousOptions && !state.resolvedDate;
    const isPast = state.resolvedDate && STXT.isInPastMonth(state.resolvedDate);

    block.setAttribute('data-state', stillMissing.length > 0 || hasAmbiguity || isPast ? 'warn' : 'ok');

    let html = '';
    html += `<div class="output-label">${draft.type === 'lembrete' ? 'lembrete detectado' : 'atividade detectada'}</div>`;
    html += `<div class="output-summary-name">${STXT.escapeHtml(draft.name || '(nome não identificado)')}</div>`;

    const metaParts = [];
    if (state.resolvedDate) metaParts.push(STXT.formatDayMonth(state.resolvedDate));
    if (draft.recurrence) metaParts.push(describeRecurrence(draft.recurrence));
    if (draft.time) metaParts.push(STXT.formatTime(draft.time));
    if (metaParts.length) {
      html += `<div class="output-summary-meta">${metaParts.map(m => `<span>${STXT.escapeHtml(m)}</span>`).join('')}</div>`;
    }

    block.innerHTML = html;

    // --- Data reconhecida, porém impossível (ex: "dia 32", "31 de abril") ---
    if (draft.dateInvalid) {
      const warn = document.createElement('div');
      warn.className = 'output-note';
      warn.style.color = 'var(--priority-alta)';
      const monthTxt = draft.dateInvalid.month ? ` de ${STXT.MONTHS_FULL[draft.dateInvalid.month - 1]}` : '';
      warn.textContent = `Acho que rolou um engano: não existe dia ${draft.dateInvalid.day}${monthTxt}. Pode me dizer a data certinha?`;
      block.appendChild(warn);
    }

    // --- Ambiguidade de data ("dia 8" em vários meses possíveis, ou
    // "sexta que vem" podendo ser a mais próxima ou a seguinte) ---
    if (hasAmbiguity) {
      const wrap = document.createElement('div');
      wrap.innerHTML = `<div class="output-note">${STXT.escapeHtml(ambiguityMessage(state.dateAmbiguousKind))}</div>`;
      const chips = document.createElement('div');
      chips.className = 'option-chips';
      state.dateAmbiguousOptions.forEach((opt, i) => {
        const chip = document.createElement('button');
        chip.className = 'option-chip';
        chip.type = 'button';
        chip.textContent = ambiguityChipLabel(opt, i, state.dateAmbiguousKind);
        chip.addEventListener('click', async () => {
          state.resolvedDate = opt;
          state.dateAmbiguousOptions = null;
          state.dateAmbiguousKind = null;
          await refreshConflicts(state);
          renderBlock(block, state);
        });
        chips.appendChild(chip);
      });
      wrap.appendChild(chips);
      block.appendChild(wrap);
    }

    // --- Campos faltando (horário / data quando não há ambiguidade a resolver) ---
    stillMissing.forEach(field => {
      const wrap = document.createElement('div');
      wrap.className = 'missing-field';
      const labelText = field === 'horario' ? 'Não peguei o horário — me diz? (ex: 19h, 7 e meia, meio-dia)'
        : field === 'data' && draft.recurrenceIncomplete === 'weekly-no-day' ? 'Toda semana em qual dia? (ex: toda segunda, seg e qua)'
        : field === 'data' ? 'Não identifiquei a data — me diz? (ex: amanhã, dia 8, 25/12)'
        : field === 'nome da atividade' ? 'Não peguei o nome da atividade, pode repetir?'
        : 'Não entendi o que anotar no lembrete, pode repetir?';
      wrap.innerHTML = `<label>${labelText}</label>`;
      const inp = document.createElement('input');
      inp.type = 'text';
      inp.value = state.missingInputs[field] || '';
      inp.addEventListener('change', async () => {
        state.missingInputs[field] = inp.value;
        await applyMissingField(state, field, inp.value);
        await refreshConflicts(state);
        renderBlock(block, state);
      });
      wrap.appendChild(inp);
      block.appendChild(wrap);
    });

    // --- Seletor de prioridade (só quando não falta nada crítico) ---
    if (isPast) {
      const warn = document.createElement('div');
      warn.className = 'output-note';
      warn.style.color = 'var(--priority-alta)';
      warn.textContent = 'Essa data já ficou no mês passado, e esse período aqui é só pra consulta, como um histórico. Bora escolher uma data mais pra frente?';
      block.appendChild(warn);
      const row = document.createElement('div');
      row.className = 'btn-row';
      row.style.marginTop = '12px';
      const cancelBtn = document.createElement('button');
      cancelBtn.className = 'btn btn-ghost';
      cancelBtn.textContent = 'descartar';
      cancelBtn.addEventListener('click', () => block.remove());
      row.appendChild(cancelBtn);
      block.appendChild(row);
    } else if (stillMissing.length === 0 && !hasAmbiguity) {
      const picker = document.createElement('div');
      picker.className = 'priority-picker';
      ['nenhuma', 'baixa', 'media', 'alta'].forEach(p => {
        const opt = document.createElement('button');
        opt.type = 'button';
        opt.className = 'priority-option' + (state.priority === p ? ' selected' : '');
        opt.dataset.p = p;
        opt.innerHTML = (p !== 'nenhuma' ? `<span class="priority-dot" data-p="${p}"></span>` : '') + STXT.priorityLabel(p);
        opt.addEventListener('click', () => {
          state.priority = p;
          renderBlock(block, state);
        });
        picker.appendChild(opt);
      });
      block.appendChild(picker);

      // --- Conflitos / proximidade ---
      if (state.conflicts.length > 0) {
        const other = state.conflicts[0];
        const warn = document.createElement('div');
        warn.className = 'output-note';
        warn.style.color = 'var(--priority-alta)';
        warn.textContent = `Antes de confirmar: você já tem "${other.name}" marcado bem no mesmo horário (${STXT.formatTime(other.time)}). Quer marcar "${draft.name}" mesmo assim?`;
        block.appendChild(warn);
      } else if (state.nearby.length > 0) {
        const other = state.nearby[0];
        const warn = document.createElement('div');
        warn.className = 'output-note';
        warn.style.color = 'var(--priority-media)';
        const gapTxt = other.gapMinutes === 0 ? 'em cima da hora, sem intervalo' : `com só ${other.gapMinutes} min de intervalo`;
        warn.textContent = `Só um toque: "${draft.name}" ficaria ${gapTxt} de "${other.name}" (${STXT.formatTime(other.time)}). Tudo bem deixar assim?`;
        block.appendChild(warn);
      }

      // --- Confirmar / cancelar ---
      const row = document.createElement('div');
      row.className = 'btn-row';
      row.style.marginTop = '12px';
      const cancelBtn = document.createElement('button');
      cancelBtn.className = 'btn btn-ghost';
      cancelBtn.textContent = 'cancelar';
      cancelBtn.addEventListener('click', () => block.remove());
      const confirmBtn = document.createElement('button');
      confirmBtn.className = 'btn btn-primary';
      confirmBtn.textContent = 'confirmar';
      confirmBtn.addEventListener('click', () => saveDraft(block, state));
      row.appendChild(cancelBtn);
      row.appendChild(confirmBtn);
      block.appendChild(row);
    } else {
      // Ainda falta algo (campo ou ambiguidade de data): sem isso, um
      // rascunho que o sistema não consegue completar sozinho ficaria
      // preso pedindo a mesma coisa pra sempre, sem jeito de sair.
      appendDiscardRow(block);
    }
  }

  function computeStillMissing(state) {
    const missing = [];
    for (const field of state.draft.missing) {
      if (field === 'data') {
        if (!state.resolvedDate && !state.dateAmbiguousOptions) missing.push('data');
      } else if (field === 'horario') {
        if (!state.draft.time) missing.push('horario');
      } else {
        missing.push(field);
      }
    }
    return missing;
  }

  async function applyMissingField(state, field, value) {
    // Re-interpreta só o pedaço digitado, reaproveitando o parser
    if (field === 'horario') {
      const normalizedValue = STXTParser.normalize(value);
      const t = STXTParser.extractColloquialTime(normalizedValue)
        || STXTParser.extractTimeRange(normalizedValue)
        || STXTParser.extractSingleTime(normalizedValue);
      if (t) {
        state.draft.time = t.end ? { start: t.start, end: t.end } : { start: t.start };
        state.draft.missing = state.draft.missing.filter(m => m !== 'horario');
      }
    } else if (field === 'data') {
      const normalizedValue = STXTParser.normalize(value);

      // Resposta a "toda semana em qual dia?": sempre interpretada
      // como dia(s) da semana pra recorrência, mesmo se for só um dia
      // — nesse contexto não é uma data única, é o dia que se repete
      // ("segunda" aqui significa "toda segunda", não "a segunda que vem").
      if (state.draft.recurrenceIncomplete === 'weekly-no-day') {
        const wl = STXTParser.extractWeekdayList(normalizedValue);
        if (wl) {
          state.draft.recurrence = { type: 'weekly', days: wl.days, matchedText: wl.matchedText };
          state.draft.recurrenceIncomplete = null;
          state.draft.dateInvalid = null;
          state.draft.missing = state.draft.missing.filter(m => m !== 'data');
          resolveInitialDate(state); // recorrência sem data explícita assume que começa hoje
        }
        return;
      }

      const d = STXTParser.extractDate(normalizedValue, state.refDate);
      if (d && d.invalid) {
        state.draft.dateInvalid = d;
      } else if (d) {
        state.draft.date = d;
        state.draft.dateInvalid = null;
        state.draft.missing = state.draft.missing.filter(m => m !== 'data');
        resolveInitialDate(state);
      } else {
        // Não é uma data pontual — tenta entender como recorrência
        // (ex: "seg a sex", "todos os dias", "toda terça"), do mesmo
        // jeito que o comando principal entende.
        const rec = STXTParser.extractRecurrence(normalizedValue, state.refDate);
        if (rec) {
          state.draft.recurrence = rec;
          state.draft.dateInvalid = null;
          state.draft.missing = state.draft.missing.filter(m => m !== 'data');
          resolveInitialDate(state); // recorrência sem data explícita assume que começa hoje
        }
      }
    } else {
      state.draft.name = value;
      state.draft.missing = state.draft.missing.filter(m => m !== field);
    }
  }

  async function saveDraft(block, state) {
    const record = STXTApp.draftToRecord(state.draft, state.priority, state.resolvedDate);
    await STXTApp.saveRecord(STXT.store, record);
    state.saved = true;
    renderBlock(block, state);
    if (window.STXTOnDataChanged) window.STXTOnDataChanged();
  }

  const ORDINAL_LABELS = { 1: '1ª', 2: '2ª', 3: '3ª', 4: '4ª', 5: '5ª', '-1': 'última' };

  function describeRecurrence(rec) {
    let base;
    if (rec.type === 'daily') base = 'todos os dias';
    else if (rec.type === 'monthly-day') base = `todo dia ${rec.day}`;
    else if (rec.type === 'monthly-weekday') base = `${ORDINAL_LABELS[rec.ordinal]} ${STXT.WEEKDAYS_FULL[rec.weekday]} do mês`;
    else if (rec.type === 'weekly') base = rec.days.map(d => STXT.WEEKDAYS_SHORT[d]).join(', ');
    else if (rec.type === 'interval') base = rec.everyDays === 14 ? 'a cada 2 semanas' : `a cada ${rec.everyDays} dias`;
    else base = '';

    // "toda segunda exceto dia 3": a exceção precisa aparecer aqui, ou
    // o usuário confirma sem saber que aquela data específica vai ficar
    // de fora — só descobriria depois, ao notar que "sumiu" da agenda.
    if (rec.exceptionDates && rec.exceptionDates.length > 0) {
      const datas = rec.exceptionDates.map(d => STXT.formatDayMonth(STXTOccurrences.toDateStr(d))).join(', ');
      base += ` (exceto ${datas})`;
    }
    return base;
  }

  return { init };
})();
