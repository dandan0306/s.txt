// ============================================================
// S.txt — Motor de Ocorrências (recorrência, conflitos, prioridades)
// ============================================================
// Módulo puro, sem dependências, sem IndexedDB. Recebe/retorna
// objetos JS simples para poder ser testado no Node e depois usado
// no navegador junto com storage.js (IndexedDB).

(function (root, factory) {
  const mod = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = mod;
  } else {
    root.STXTOccurrences = mod;
  }
})(typeof self !== 'undefined' ? self : this, function () {

  // ----------------------------------------------------------
  // Utilidades de data (strings 'YYYY-MM-DD' em horário local,
  // nunca usamos Date+toISOString puro para evitar bugs de fuso)
  // ----------------------------------------------------------

  function toDateStr(d) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function fromDateStr(s) {
    const [y, m, d] = s.split('-').map(Number);
    return new Date(y, m - 1, d);
  }

  function addDaysStr(dateStr, n) {
    const d = fromDateStr(dateStr);
    d.setDate(d.getDate() + n);
    return toDateStr(d);
  }

  function diffDays(fromStr, toStr) {
    const a = fromDateStr(fromStr);
    const b = fromDateStr(toStr);
    return Math.round((b - a) / 86400000);
  }

  function weekdayOf(dateStr) {
    return fromDateStr(dateStr).getDay(); // 0=domingo ... 6=sabado
  }

  // N-ésimo dia-da-semana de um mês (ordinal 1..5, ou -1 pro último),
  // devolvido como 'YYYY-MM-DD', ou null se esse mês não tiver essa
  // ocorrência (ex: não existe "5º domingo" em todo mês).
  function nthWeekdayDateStr(year, monthIndex, weekday, ordinal) {
    if (ordinal === -1) {
      const last = new Date(year, monthIndex + 1, 0);
      let day = last.getDate();
      while (new Date(year, monthIndex, day).getDay() !== weekday) day--;
      return toDateStr(new Date(year, monthIndex, day));
    }
    const first = new Date(year, monthIndex, 1);
    const offsetToFirst = (weekday - first.getDay() + 7) % 7;
    const day = 1 + offsetToFirst + (ordinal - 1) * 7;
    const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
    if (day > daysInMonth) return null;
    return toDateStr(new Date(year, monthIndex, day));
  }

  function isInRange(dateStr, rangeStart, rangeEnd) {
    return dateStr >= rangeStart && dateStr <= rangeEnd;
  }

  // ----------------------------------------------------------
  // EXPANSÃO DE RECORRÊNCIA
  // ----------------------------------------------------------
  // `record` (série recorrente) tem o formato:
  // {
  //   id, type: 'atividade',
  //   name, time: {start:{hour,minute}, end?}, priority,
  //   startDate: 'YYYY-MM-DD',      // primeira ocorrência
  //   endDate: 'YYYY-MM-DD' | null, // null = indefinido (sem fim)
  //   recurrence: { type: 'daily' } |
  //               { type: 'weekly', days: [0..6] } |
  //               { type: 'monthly-day', day: 1..31 },
  //   exceptions: {
  //     'YYYY-MM-DD': { deleted: true } |
  //                   { name?, time?, priority? }  // override pontual
  //   }
  // }
  //
  // Retorna uma lista de ocorrências concretas dentro de [rangeStart, rangeEnd]:
  // { seriesId, occurrenceDate, name, time, priority, isRecurring: true }

  function expandRecurrence(series, rangeStart, rangeEnd) {
    const out = [];
    const exceptions = series.exceptions || {};
    const effectiveEnd = series.endDate && series.endDate < rangeEnd ? series.endDate : rangeEnd;
    const effectiveStart = series.startDate > rangeStart ? series.startDate : rangeStart;

    if (effectiveStart > effectiveEnd) return out;

    const rec = series.recurrence;
    let cursor = effectiveStart;

    // Para recorrência semanal/mensal, ajustamos o cursor inicial
    // para não perder ocorrências que caem exatamente na borda.
    let guard = 0;
    while (cursor <= effectiveEnd && guard < 4000) {
      guard++;
      let matches = false;

      if (rec.type === 'daily') {
        matches = true;
      } else if (rec.type === 'weekly') {
        matches = rec.days.includes(weekdayOf(cursor));
      } else if (rec.type === 'monthly-day') {
        matches = fromDateStr(cursor).getDate() === rec.day;
      } else if (rec.type === 'monthly-weekday') {
        const d = fromDateStr(cursor);
        matches = nthWeekdayDateStr(d.getFullYear(), d.getMonth(), rec.weekday, rec.ordinal) === cursor;
      } else if (rec.type === 'interval') {
        // "de 15 em 15 dias" / "a cada N dias" / "quinzenal" — conta a
        // partir da data de início da série, não de hoje, pra ficar
        // estável mesmo se a pessoa só for ver a agenda dias depois.
        const dias = diffDays(series.startDate, cursor);
        matches = dias >= 0 && dias % rec.everyDays === 0;
      }

      if (matches && cursor >= series.startDate) {
        const exc = exceptions[cursor];
        if (!exc || !exc.deleted) {
          out.push({
            seriesId: series.id,
            occurrenceDate: cursor,
            name: (exc && exc.name) || series.name,
            time: (exc && exc.time) || series.time,
            priority: (exc && exc.priority !== undefined) ? exc.priority : series.priority,
            type: series.type,
            isRecurring: true,
          });
        }
      }
      cursor = addDaysStr(cursor, 1);
    }
    return out;
  }

  // `records` é a lista completa de registros salvos (mistura de
  // atividades avulsas, séries recorrentes e lembretes).
  // Retorna todas as ocorrências concretas visíveis no intervalo.
  function getOccurrencesInRange(records, rangeStart, rangeEnd) {
    const out = [];
    for (const r of records) {
      if (r.recurrence) {
        out.push(...expandRecurrence(r, rangeStart, rangeEnd));
      } else {
        // atividade ou lembrete avulso, data única
        if (isInRange(r.date, rangeStart, rangeEnd)) {
          out.push({
            seriesId: null,
            recordId: r.id,
            occurrenceDate: r.date,
            name: r.name,
            time: r.time,
            priority: r.priority,
            type: r.type,
            isRecurring: false,
          });
        }
      }
    }
    out.sort((a, b) => {
      if (a.occurrenceDate !== b.occurrenceDate) return a.occurrenceDate < b.occurrenceDate ? -1 : 1;
      const at = a.time ? a.time.start.hour * 60 + a.time.start.minute : -1;
      const bt = b.time ? b.time.start.hour * 60 + b.time.start.minute : -1;
      return at - bt;
    });
    return out;
  }

  // ----------------------------------------------------------
  // EDIÇÃO DE SÉRIES: "somente esta" vs "esta e as próximas"
  // ----------------------------------------------------------

  // Marca uma ocorrência específica como excluída (exclusão avulsa)
  function deleteSingleOccurrence(series, occurrenceDate) {
    const updated = { ...series, exceptions: { ...(series.exceptions || {}) } };
    updated.exceptions[occurrenceDate] = { deleted: true };
    return updated;
  }

  // Edita apenas uma ocorrência (fica diferente das demais da série)
  function editSingleOccurrence(series, occurrenceDate, fields) {
    const updated = { ...series, exceptions: { ...(series.exceptions || {}) } };
    updated.exceptions[occurrenceDate] = { ...(updated.exceptions[occurrenceDate] || {}), ...fields };
    return updated;
  }

  // "Esta e as próximas": encerra a série original um dia antes da
  // ocorrência editada e cria uma nova série a partir dela com os
  // novos valores. Retorna { originalSeries, newSeries }.
  function splitSeriesFromDate(series, occurrenceDate, newFields, newId) {
    const dayBefore = addDaysStr(occurrenceDate, -1);
    const originalSeries = { ...series, endDate: dayBefore };
    const newSeries = {
      ...series,
      ...newFields,
      id: newId,
      startDate: occurrenceDate,
      endDate: series.endDate, // preserva o fim original, se houver
      exceptions: {}, // exceções futuras da série antiga não se aplicam mais
    };
    return { originalSeries, newSeries };
  }

  // ----------------------------------------------------------
  // DETECÇÃO DE CONFLITOS
  // ----------------------------------------------------------

  // Converte um horário (possivelmente atravessando meia-noite) em
  // um intervalo [startMinutes, endMinutes) relativo à meia-noite do
  // seu próprio dia. Quando end <= start, entende-se que a atividade
  // termina no dia seguinte (ex: 22h-02h => [1320, 1560]).
  function toMinuteRange(time) {
    if (!time || !time.start) return null;
    const start = time.start.hour * 60 + time.start.minute;
    if (!time.end) {
      // Horário pontual, sem duração definida (só "hora de início").
      // Representamos como um intervalo de 1 minuto para que dois
      // eventos pontuais no mesmo horário sejam detectados como
      // conflito (uma comparação de largura zero contra largura zero
      // nunca "overlap" numa checagem de desigualdade estrita).
      return [start, start + 1];
    }
    let end = time.end.hour * 60 + time.end.minute;
    if (end <= start) end += 24 * 60; // atravessa a meia-noite
    return [start, end];
  }

  function rangesOverlap(a, b) {
    if (!a || !b) return false;
    return a[0] < b[1] && b[0] < a[1];
  }

  // Converte a ocorrência para minutos relativos à MEIA-NOITE do dia do
  // candidato — mesmo quando a ocorrência é de um dia diferente (ontem
  // ou amanhã), o que é necessário para atividades que atravessam a
  // meia-noite em qualquer uma das duas direções.
  function toRelativeMinuteRange(occ, candidateDate) {
    const range = toMinuteRange(occ.time);
    if (!range) return null;
    if (occ.occurrenceDate === candidateDate) return range;
    const dayOffset = diffDays(candidateDate, occ.occurrenceDate); // ontem=-1, amanhã=+1
    return [range[0] + dayOffset * 24 * 60, range[1] + dayOffset * 24 * 60];
  }

  // Verifica conflitos de um candidato (nova atividade ou edição)
  // contra ocorrências já existentes, considerando também atividades
  // do dia anterior ou seguinte que atravessam a meia-noite e "invadem"
  // a data do candidato.
  // `candidate`: { occurrenceDate, time, excludeSeriesId?, excludeRecordId? }
  // `existingOccurrences`: ocorrências já calculadas cobrindo pelo
  // menos [diaAnterior, occurrenceDate, diaSeguinte] — normalmente
  // obtidas com getOccurrencesInRange numa janela de 3 dias.
  function findConflicts(candidate, existingOccurrences) {
    const candRange = toMinuteRange(candidate.time);
    if (!candRange) return [];

    return existingOccurrences.filter(occ => {
      if (occ.type === 'lembrete') return false; // lembretes não têm horário fixo, não geram conflito
      if (candidate.excludeSeriesId && occ.seriesId === candidate.excludeSeriesId) return false;
      if (candidate.excludeRecordId && occ.recordId === candidate.excludeRecordId) return false;

      const occRange = toRelativeMinuteRange(occ, candidate.occurrenceDate);
      return rangesOverlap(candRange, occRange);
    });
  }

  // "Atividades muito próximas": não chegam a se sobrepor, mas o
  // intervalo entre elas é pequeno — incluindo o caso de "encostar"
  // exatamente (uma começa no minuto em que a outra termina, gap = 0).
  // Usado para o aviso mencionado na especificação além do conflito de
  // horário propriamente dito.
  function findNearbyActivities(candidate, existingOccurrences, thresholdMinutes) {
    const candRange = toMinuteRange(candidate.time);
    if (!candRange) return [];

    return existingOccurrences.filter(occ => {
      if (occ.type === 'lembrete') return false;
      if (candidate.excludeSeriesId && occ.seriesId === candidate.excludeSeriesId) return false;
      if (candidate.excludeRecordId && occ.recordId === candidate.excludeRecordId) return false;

      const occRange = toRelativeMinuteRange(occ, candidate.occurrenceDate);
      if (!occRange) return false;
      if (rangesOverlap(candRange, occRange)) return false; // isso já é conflito, não duplica como "próximo"

      let gap;
      if (candRange[1] <= occRange[0]) gap = occRange[0] - candRange[1];
      else if (occRange[1] <= candRange[0]) gap = candRange[0] - occRange[1];
      else gap = 0;

      occ.gapMinutes = gap; // anexado pra permitir mensagens humanizadas do tipo "faltam N min"
      return gap <= thresholdMinutes;
    });
  }

  // ----------------------------------------------------------
  // AVISOS DE PRIORIDADE (Aba Hoje)
  // ----------------------------------------------------------
  // Retorna as próximas ocorrências com prioridade definida (!= null/'nenhuma')
  // dentro de uma janela de `windowDays` a partir de `todayStr`,
  // cada uma com o número de dias restantes.
  // `windowsByPriority` é um objeto tipo { baixa: 7, media: 15, alta: 30 } —
  // cada nível de prioridade só "acende o aviso" dentro da sua própria
  // janela (baixa prioridade avisa mais em cima da hora; alta avisa com
  // bem mais antecedência).
  function getPriorityAlerts(records, todayStr, windowsByPriority) {
    const maxWindow = Math.max(0, ...Object.values(windowsByPriority));
    const rangeEnd = addDaysStr(todayStr, maxWindow);
    const occs = getOccurrencesInRange(records, todayStr, rangeEnd);
    return occs
      .filter(o => o.priority && o.priority !== 'nenhuma')
      .map(o => ({ ...o, daysRemaining: diffDays(todayStr, o.occurrenceDate) }))
      .filter(o => o.daysRemaining <= (windowsByPriority[o.priority] ?? 0))
      .sort((a, b) => a.daysRemaining - b.daysRemaining);
  }

  return {
    toDateStr,
    fromDateStr,
    addDaysStr,
    diffDays,
    weekdayOf,
    expandRecurrence,
    getOccurrencesInRange,
    deleteSingleOccurrence,
    editSingleOccurrence,
    splitSeriesFromDate,
    findConflicts,
    findNearbyActivities,
    getPriorityAlerts,
    toMinuteRange,
    nthWeekdayDateStr,
  };
});
