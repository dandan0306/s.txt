// ============================================================
// S.txt — Camada de aplicação (orquestra parser + occurrences + store)
// ============================================================

(function (root, factory) {
  let Parser, Occ;
  if (typeof module === 'object' && module.exports) {
    Parser = require('./parser.js');
    Occ = require('./occurrences.js');
    module.exports = factory(Parser, Occ);
  } else {
    root.STXTApp = factory(root.STXTParser, root.STXTOccurrences);
  }
})(typeof self !== 'undefined' ? self : this, function (Parser, Occ) {

  // Janela de dias usada nos avisos de prioridade da Aba Hoje.
  // Cada nível de prioridade avisa com uma antecedência diferente:
  // baixa só entra no radar mais perto da data, alta avisa bem antes.
  const PRIORITY_ALERT_WINDOWS = { baixa: 7, media: 15, alta: 30 };

  // ----------------------------------------------------------
  // 1. INTERPRETAÇÃO DA MENSAGEM → "RASCUNHOS" PRONTOS PRA REVISÃO
  // ----------------------------------------------------------
  // Recebe o texto digitado pelo usuário e devolve uma lista de
  // rascunhos (um por atividade/lembrete detectado), já indicando
  // o que falta preencher. Nada é salvo aqui ainda.
  function interpretMessage(rawMessage, refDate, forceType) {
    return Parser.interpretMessage(rawMessage, refDate, forceType);
  }

  function draftIsComplete(draft) {
    return draft.missing.length === 0;
  }

  // Converte um rascunho (já sem pendências) + prioridade escolhida
  // pelo usuário num registro pronto para salvar no store.
  // `draft.date` pode ser: {kind:'relative'|'relative-n', date: Date},
  // {kind:'day-only', day:N} (dia sem mês — precisa ser resolvido
  // contra o trimestre visível antes de chegar aqui) ou
  // {kind:'explicit', day:N, month:N}.
  function draftToRecord(draft, priority, resolvedDateStr) {
    const base = {
      type: draft.type,
      name: draft.name,
      priority: priority || null,
    };
    if (draft.type === 'lembrete') {
      return { ...base, date: resolvedDateStr };
    }
    if (draft.recurrence) {
      // Campos que só existem pra ajudar o parser (matchedText pra
      // limpar o nome, exceptionDates como Date objects antes de virar
      // string) não devem ir pro registro salvo — só o padrão de
      // recorrência em si.
      const { matchedText, exceptoMatchedText, exceptionDates, ...recurrencePattern } = draft.recurrence;
      const exceptions = {};
      if (exceptionDates) {
        exceptionDates.forEach(d => { exceptions[Occ.toDateStr(d)] = { deleted: true }; });
      }
      return {
        ...base,
        recurrence: recurrencePattern,
        startDate: resolvedDateStr,
        endDate: null,
        time: draft.time,
        exceptions,
      };
    }
    return { ...base, date: resolvedDateStr, time: draft.time };
  }

  // ----------------------------------------------------------
  // 2. RESOLUÇÃO DE "dia N" AMBÍGUO CONTRA O TRIMESTRE VISÍVEL
  // ----------------------------------------------------------
  // O calendário sempre mostra 3 meses (anterior, atual, próximo).
  // Se o usuário disse só "dia 8", pode existir "dia 8" em mais de
  // um desses meses — nesse caso é ambíguo e precisa perguntar.
  function resolveDayOnly(day, refDate) {
    const ref = refDate ? new Date(refDate) : new Date();
    const todayStr = Occ.toDateStr(new Date(ref.getFullYear(), ref.getMonth(), ref.getDate()));
    // O mês passado nunca entra como opção aqui: ele é histórico e não
    // aceita novos compromissos, então não faz sentido oferecê-lo. E
    // dentro do mês atual, um dia que já passou (antes de hoje)
    // também não entra — não faz sentido oferecer "dia 17" apontando
    // pra um 17 que já ficou pra trás neste mês.
    const months = [0, 1].map(offset => {
      const d = new Date(ref.getFullYear(), ref.getMonth() + offset, 1);
      return { year: d.getFullYear(), month: d.getMonth() };
    });
    const candidates = months
      .filter(({ year, month }) => day <= new Date(year, month + 1, 0).getDate())
      .map(({ year, month }) => Occ.toDateStr(new Date(year, month, day)))
      .filter(dateStr => dateStr >= todayStr);
    if (candidates.length === 1) {
      return { ambiguous: false, date: candidates[0] };
    }
    if (candidates.length === 0) {
      // não deveria acontecer na prática (o mês seguinte sempre cobre
      // qualquer dia válido e é sempre >= hoje), mas por segurança não
      // trava sem nenhuma opção
      return { ambiguous: false, date: Occ.toDateStr(new Date(months[1].year, months[1].month, day)) };
    }
    return { ambiguous: true, options: candidates };
  }

  function resolveExplicitDate(day, month, refDate) {
    const ref = refDate ? new Date(refDate) : new Date();
    let year = ref.getFullYear();
    // Se a data (dia/mês) já passou este ano, assume o próximo ano
    // apenas quando a diferença for grande (evita mandar tudo pro
    // ano seguinte por causa de fuso/borda); regra simples: se o
    // mês/dia é anterior a hoje em mais de 30 dias de "look-back",
    // joga pro ano que vem.
    let candidate = new Date(year, month - 1, day);
    const diff = Occ.diffDays(Occ.toDateStr(ref), Occ.toDateStr(candidate));
    if (diff < -30) {
      year += 1;
      candidate = new Date(year, month - 1, day);
    }
    // JS "rola" datas impossíveis pro mês seguinte em silêncio (ex: 29
    // de fevereiro num ano não-bissexto vira 1º de março). Detectamos
    // isso comparando o mês resultante com o mês pedido.
    if (candidate.getMonth() !== month - 1) {
      return null; // dia 29/02 não existe nesse ano específico
    }
    return Occ.toDateStr(candidate);
  }

  // ----------------------------------------------------------
  // 3. VERIFICAÇÃO DE CONFLITOS ANTES DE SALVAR
  // ----------------------------------------------------------
  const NEARBY_THRESHOLD_MINUTES = 60;

  async function checkConflicts(store, candidate) {
    const all = await store.getAll();
    const prevDate = Occ.addDaysStr(candidate.occurrenceDate, -1);
    const nextDate = Occ.addDaysStr(candidate.occurrenceDate, 1);
    const nearby = Occ.getOccurrencesInRange(all, prevDate, nextDate);
    return {
      conflicts: Occ.findConflicts(candidate, nearby),
      nearby: Occ.findNearbyActivities(candidate, nearby, NEARBY_THRESHOLD_MINUTES),
    };
  }

  // ----------------------------------------------------------
  // 4. SALVAR REGISTRO (após resumo confirmado + prioridade + conflitos revisados)
  // ----------------------------------------------------------
  async function saveRecord(store, record) {
    return store.add(record);
  }

  // ----------------------------------------------------------
  // 5. EDIÇÃO / EXCLUSÃO (Página do Dia)
  // ----------------------------------------------------------

  // Exclui uma atividade avulsa ou lembrete inteiro.
  async function deleteRecord(store, recordId) {
    return store.remove(recordId);
  }

  // Exclui uma ocorrência de uma série recorrente.
  //   scope: 'single' | 'future'
  async function deleteOccurrence(store, seriesId, occurrenceDate, scope) {
    const series = await store.get(seriesId);
    if (!series) throw new Error('Série não encontrada');
    if (scope === 'single') {
      const updated = Occ.deleteSingleOccurrence(series, occurrenceDate);
      return store.update(seriesId, updated);
    }
    // 'future': encerra a série um dia antes da ocorrência (não recria nova)
    const dayBefore = Occ.addDaysStr(occurrenceDate, -1);
    return store.update(seriesId, { endDate: dayBefore });
  }

  // Edita uma ocorrência de uma série recorrente.
  //   scope: 'single' | 'future'
  async function editOccurrence(store, seriesId, occurrenceDate, fields, scope) {
    const series = await store.get(seriesId);
    if (!series) throw new Error('Série não encontrada');
    if (scope === 'single') {
      const updated = Occ.editSingleOccurrence(series, occurrenceDate, fields);
      return store.update(seriesId, updated);
    }
    // 'future': divide a série em duas
    const newId = seriesId + '-' + Date.now();
    const { originalSeries, newSeries } = Occ.splitSeriesFromDate(series, occurrenceDate, fields, newId);
    await store.update(seriesId, originalSeries);
    return store.add(newSeries);
  }

  // Edita um registro avulso (atividade sem recorrência, ou lembrete).
  async function editRecord(store, recordId, fields) {
    return store.update(recordId, fields);
  }

  // ----------------------------------------------------------
  // 6. LEITURA PARA AS TELAS
  // ----------------------------------------------------------

  // Aba Calendário / Página do Dia: tudo que acontece num dia.
  async function getDay(store, dateStr) {
    const all = await store.getAll();
    return Occ.getOccurrencesInRange(all, dateStr, dateStr);
  }

  // Calendário: quais dias do intervalo têm prioridade (para as bolinhas),
  // com a lista de níveis de prioridade de cada dia (não só se tem ou
  // não) — usado pra colorir e contar as bolinhas certinho.
  async function getPriorityByDay(store, rangeStart, rangeEnd) {
    const all = await store.getAll();
    const occs = Occ.getOccurrencesInRange(all, rangeStart, rangeEnd);
    const map = {};
    occs.forEach(o => {
      if (o.priority && o.priority !== 'nenhuma') {
        if (!map[o.occurrenceDate]) map[o.occurrenceDate] = [];
        map[o.occurrenceDate].push(o.priority);
      }
    });
    return map;
  }

  // Aba Hoje
  async function getTodayView(store, todayStr) {
    const all = await store.getAll();
    const dayOccs = Occ.getOccurrencesInRange(all, todayStr, todayStr);
    const atividades = dayOccs.filter(o => o.type === 'atividade').sort((a, b) => {
      const at = a.time ? a.time.start.hour * 60 + a.time.start.minute : 0;
      const bt = b.time ? b.time.start.hour * 60 + b.time.start.minute : 0;
      return at - bt;
    });
    const lembretes = dayOccs.filter(o => o.type === 'lembrete');
    const avisos = Occ.getPriorityAlerts(all, todayStr, PRIORITY_ALERT_WINDOWS)
      .filter(a => a.occurrenceDate !== todayStr); // "se aproximando", hoje já está na lista de atividades
    return { avisos, atividades, lembretes };
  }

  // Aba Prioridades: todas as ocorrências com prioridade no trimestre visível
  async function getPriorityView(store, rangeStart, rangeEnd) {
    const all = await store.getAll();
    const occs = Occ.getOccurrencesInRange(all, rangeStart, rangeEnd);
    return occs.filter(o => o.priority && o.priority !== 'nenhuma');
  }

  // Busca: qualquer trecho do nome, em atividades e lembretes
  async function search(store, query, rangeStart, rangeEnd) {
    const all = await store.getAll();
    const occs = Occ.getOccurrencesInRange(all, rangeStart, rangeEnd);
    const q = Parser.normalize(query);
    return occs.filter(o => Parser.normalize(o.name || '').includes(q));
  }

  // ----------------------------------------------------------
  // 7. COMANDOS DE EDIÇÃO POR LINGUAGEM NATURAL
  // ----------------------------------------------------------

  function normalizeName(s) {
    return Parser.normalize(s || '');
  }

  // Acha registros cujo nome "bate" com a frase-alvo do comando (busca
  // por inclusão nos dois sentidos, pra tolerar referências parciais
  // como "trabalho" batendo com "trabalho remoto").
  async function findMatchingRecords(store, namePhrase, opts) {
    opts = opts || {};
    const all = await store.getAll();
    const q = normalizeName(namePhrase);
    if (!q) return [];
    return all.filter(r => {
      if (opts.type && r.type !== opts.type) return false;
      if (opts.onlyRecurring && !r.recurrence) return false;
      const rn = normalizeName(r.name);
      return rn === q || rn.includes(q) || q.includes(rn);
    });
  }

  // Resolve um `dateInfo` (saída do Parser.extractDate) pra uma data
  // concreta, incluindo a mesma ambiguidade de "dia N" e a mesma regra
  // de excluir o mês passado das opções — igual ao fluxo de cadastro.
  function resolveCommandDate(dateInfo, refDate) {
    if (!dateInfo) return null;
    if (dateInfo.kind === 'relative' || dateInfo.kind === 'relative-n') {
      return { resolvedDate: Occ.toDateStr(dateInfo.date) };
    }
    if (dateInfo.kind === 'weekday-que-vem') {
      return {
        ambiguousOptions: [Occ.toDateStr(dateInfo.nearDate), Occ.toDateStr(dateInfo.farDate)],
        ambiguousKind: 'weekday-que-vem',
      };
    }
    if (dateInfo.kind === 'explicit') {
      const resolved = resolveExplicitDate(dateInfo.day, dateInfo.month, refDate);
      return resolved ? { resolvedDate: resolved } : { invalid: true };
    }
    if (dateInfo.kind === 'day-only') {
      const r = resolveDayOnly(dateInfo.day, refDate);
      if (r.ambiguous) return { ambiguousOptions: r.options, ambiguousKind: 'day-only' };
      return { resolvedDate: r.date };
    }
    return null;
  }

  // Executa o comando já resolvido (registro-alvo definido, data
  // resolvida se necessário) contra o store.
  async function executeEditCommand(store, cmd, record) {
    switch (cmd.action) {
      case 'remove-weekdays': {
        if (!record.recurrence) return { error: 'nao-recorrente' };
        let days;
        if (record.recurrence.type === 'daily') {
          days = [0, 1, 2, 3, 4, 5, 6].filter(d => !cmd.days.includes(d));
        } else if (record.recurrence.type === 'weekly') {
          days = record.recurrence.days.filter(d => !cmd.days.includes(d));
        } else {
          return { error: 'nao-compativel-semanal' };
        }
        if (days.length === 0) return { error: 'ficaria-sem-nenhum-dia' };
        const updated = await store.update(record.id, { recurrence: { type: 'weekly', days } });
        return { ok: true, record: updated };
      }
      case 'remove-occurrence': {
        if (record.recurrence) {
          await deleteOccurrence(store, record.id, cmd.resolvedDate, 'single');
        } else {
          await deleteRecord(store, record.id);
        }
        return { ok: true };
      }
      case 'end-series': {
        if (!record.recurrence) return { error: 'nao-recorrente' };
        await deleteOccurrence(store, record.id, cmd.resolvedDate, 'future');
        return { ok: true };
      }
      case 'remove-all': {
        await store.remove(record.id);
        return { ok: true };
      }
      case 'rename': {
        const updated = await store.update(record.id, { name: cmd.newName });
        return { ok: true, record: updated };
      }
      case 'edit-time': {
        if (!record.time) return { error: 'sem-horario-aplicavel' }; // lembrete não tem horário

        // Sem recorte por dia da semana: muda o horário da série/data inteira.
        if (!cmd.days || cmd.days.length === 0) {
          const updated = await store.update(record.id, { time: cmd.newTime });
          return { ok: true, record: updated };
        }

        // Com recorte por dia da semana: só faz sentido pra série
        // semanal (recorrência do tipo 'weekly' ou 'daily' — 'daily'
        // vira 'weekly' com os 7 dias na hora de restringir).
        if (!record.recurrence || (record.recurrence.type !== 'weekly' && record.recurrence.type !== 'daily')) {
          return { error: 'dias-nao-aplicavel' };
        }
        const currentDays = record.recurrence.type === 'daily'
          ? [0, 1, 2, 3, 4, 5, 6]
          : record.recurrence.days;
        const affectedDays = cmd.days.filter(d => currentDays.includes(d));
        if (affectedDays.length === 0) return { error: 'dias-nao-aplicavel' };
        const remainingDays = currentDays.filter(d => !affectedDays.includes(d));

        // Se o recorte cobre TODOS os dias da série, é a mesma coisa
        // que mudar o horário inteiro — não precisa dividir.
        if (remainingDays.length === 0) {
          const updated = await store.update(record.id, {
            recurrence: { type: 'weekly', days: currentDays },
            time: cmd.newTime,
          });
          return { ok: true, record: updated };
        }

        // Divide em duas séries: a original fica só com os dias que
        // NÃO mudaram (mesmo horário de antes), e uma nova série é
        // criada com os dias afetados no horário novo.
        const updatedOriginal = await store.update(record.id, {
          recurrence: { type: 'weekly', days: remainingDays },
        });
        const { id, exceptions, ...rest } = record;
        const newRecord = await store.add({
          ...rest,
          recurrence: { type: 'weekly', days: affectedDays },
          time: cmd.newTime,
          exceptions: {},
        });
        return { ok: true, record: updatedOriginal, splitRecord: newRecord };
      }
      case 'edit-priority': {
        const updated = await store.update(record.id, { priority: cmd.newPriority });
        return { ok: true, record: updated };
      }
      default:
        return { error: 'acao-desconhecida' };
    }
  }

  return {
    PRIORITY_ALERT_WINDOWS,
    interpretMessage,
    draftIsComplete,
    draftToRecord,
    resolveDayOnly,
    resolveExplicitDate,
    checkConflicts,
    saveRecord,
    deleteRecord,
    deleteOccurrence,
    editOccurrence,
    editRecord,
    getDay,
    getPriorityByDay,
    getTodayView,
    getPriorityView,
    search,
    findMatchingRecords,
    resolveCommandDate,
    executeEditCommand,
  };
});
