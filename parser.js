// ============================================================
// S.txt — Parser de Linguagem Natural (sem IA, baseado em regras)
// ============================================================
// Módulo puro, sem dependências. Roda em navegador ou Node.
// Exporta funções via CommonJS (module.exports) para testes,
// e também é compatível com <script> simples (window.STXTParser).

(function (root, factory) {
  const mod = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = mod;
  } else {
    root.STXTParser = mod;
  }
})(typeof self !== 'undefined' ? self : this, function () {

  // ----------------------------------------------------------
  // 1. NORMALIZAÇÃO
  // ----------------------------------------------------------

  function removeAccents(str) {
    return str.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  }

  // Remove pontuação livre (vírgulas, pontos, dois-pontos, hífens)
  // quando não fazem parte de um número (ex: "18:00" e "08/09"
  // devem ser preservados nesta etapa — tratamos isso separadamente
  // durante a extração, então aqui só limpamos pontuação "solta"
  // usada como separador de frase).
  function stripFreePunctuation(str) {
    // Substitui vírgulas, pontos finais de frase e hífens isolados
    // (cercados de espaço ou no início/fim) por espaço.
    // Mantém dois-pontos e hífens colados a dígitos (18:00, 08-09).
    return str
      .replace(/,/g, ' ')
      .replace(/(^|\s)-(\s|$)/g, ' ')
      .replace(/:(?!\d)/g, ' ')   // ':' que não é seguido de dígito vira espaço
      .replace(/(?<!\d):/g, m => m) // placeholder (mantido por clareza)
      .replace(/\.(?!\d)/g, ' ')   // '.' que não é decimal/hora vira espaço
      .replace(/\s+/g, ' ')
      .trim();
  }

  function normalize(text) {
    let t = text.toLowerCase();
    t = removeAccents(t);
    t = t.replace(/[ºª]/g, 'a'); // "2º"/"2ª" -> "2a" (indicador ordinal)
    t = stripFreePunctuation(t);
    t = t.replace(/\s+/g, ' ').trim();
    return t;
  }

  // ----------------------------------------------------------
  // 2. DICIONÁRIOS DE EQUIVALÊNCIA
  // ----------------------------------------------------------

  const WEEKDAY_MAP = {
    'domingo': 0, 'dom': 0,
    'segunda': 1, 'segunda-feira': 1, 'segundafeira': 1, 'seg': 1, '2a': 1, '2a-feira': 1,
    'terca': 2, 'terca-feira': 2, 'tercafeira': 2, 'ter': 2, '3a': 2, '3a-feira': 2,
    'quarta': 3, 'quarta-feira': 3, 'quartafeira': 3, 'qua': 3, '4a': 3, '4a-feira': 3,
    'quinta': 4, 'quinta-feira': 4, 'quintafeira': 4, 'qui': 4, '5a': 4, '5a-feira': 4,
    'sexta': 5, 'sexta-feira': 5, 'sextafeira': 5, 'sex': 5, '6a': 5, '6a-feira': 5,
    'sabado': 6, 'sab': 6,
  };

  // Ordenado do mais longo pro mais curto: evita que uma abreviação de
  // 3 letras "vença" por engano uma alternativa mais específica.
  const WEEKDAY_WORD_ALT = Object.keys(WEEKDAY_MAP).sort((a, b) => b.length - a.length).join('|');

  // ----------------------------------------------------------
  // 2b. DETECÇÃO FLEXÍVEL DE LISTAS DE DIAS DA SEMANA
  // ----------------------------------------------------------
  // Reconhece dias da semana em qualquer uma dessas formas, e listas
  // deles separadas por espaço, vírgula ou "e":
  //   - nome completo ou abreviação: "segunda" / "seg"
  //   - singular ou plural: "segunda" / "segundas"
  //   - com ou sem "feira(s)", colado, com espaço ou hífen:
  //     "segunda-feira" / "segunda feira" / "segundas feiras" / "segundafeira"
  //   - com ou sem um prefixo indicador na frente: "toda(s) (as)?",
  //     "nas", "nos", "na", "no", "aos", "as"
  // Usado tanto pra recorrência semanal no cadastro (extractRecurrence,
  // abaixo) quanto pelos comandos de edição (edit-commands.js), que
  // reaproveitam esta função pra ficarem consistentes.
  const WEEKDAY_ROOTS = [
    ['domingo', 0], ['dom', 0],
    ['segunda', 1], ['seg', 1], ['2a', 1],
    ['terca', 2], ['ter', 2], ['3a', 2],
    ['quarta', 3], ['qua', 3], ['4a', 3],
    ['quinta', 4], ['qui', 4], ['5a', 4],
    ['sexta', 5], ['sex', 5], ['6a', 5],
    ['sabado', 6], ['sab', 6],
  ];
  const WEEKDAY_ROOT_ALT = WEEKDAY_ROOTS.map(r => r[0]).sort((a, b) => b.length - a.length).join('|');
  // unidade: raiz + "s" opcional (plural) + "feira(s)" opcional (hífen, espaço ou colado)
  const WEEKDAY_UNIT_SRC = '(?:' + WEEKDAY_ROOT_ALT + ')s?(?:[\\s-]?feiras?)?';
  const WEEKDAY_PREFIX_SRC = 'toda[s]?(?:\\s+as)?|nas|nos|na|no|aos|as';

  function weekdayIndexFromUnit(unitText) {
    let w = unitText.trim();
    w = w.replace(/[\s-]?feiras?$/, ''); // remove sufixo "feira(s)"
    w = w.replace(/s$/, ''); // remove plural da raiz
    const found = WEEKDAY_ROOTS.find(r => r[0] === w);
    return found ? found[1] : undefined;
  }

  // Acha o primeiro "grupo" de dias da semana no texto: uma sequência
  // de unidades de dia conectadas só por espaço, vírgula ou "e" (mais
  // nada no meio). Um texto solto qualquer entre duas unidades quebra
  // o grupo.
  function findWeekdayGroup(text) {
    const re = new RegExp('\\b(' + WEEKDAY_UNIT_SRC + ')\\b', 'gi');
    let m;
    let group = null;
    while ((m = re.exec(text))) {
      const idx = weekdayIndexFromUnit(m[1]);
      if (idx === undefined) continue;
      if (!group) {
        group = { start: m.index, end: m.index + m[1].length, days: [idx] };
      } else if (/^(?:\s*,\s*|\s+e\s+|\s+)$/.test(text.slice(group.end, m.index))) {
        group.days.push(idx);
        group.end = m.index + m[1].length;
      } else {
        break; // texto não-conector no meio: fecha no primeiro grupo achado
      }
    }
    return group;
  }

  // Retorna { days, matchedText, prefixText } ou null. `matchedText`
  // já inclui o prefixo indicador quando presente logo antes do
  // grupo, pra remoção limpa por quem chamar isso.
  function extractWeekdayList(text) {
    const group = findWeekdayGroup(text);
    if (!group) return null;
    const beforeTrimmed = text.slice(0, group.start).replace(/\s+$/, '');
    const prefixMatch = beforeTrimmed.match(new RegExp('\\b(' + WEEKDAY_PREFIX_SRC + ')$'));
    const days = [...new Set(group.days)];
    const start = prefixMatch ? beforeTrimmed.length - prefixMatch[1].length : group.start;
    return {
      days,
      matchedText: text.slice(start, group.end),
      prefixText: prefixMatch ? prefixMatch[1] : '',
    };
  }

  // "primeira quinta-feira", "segundo domingo", "última sexta" — usado
  // tanto pra uma data única ("a primeira quinta-feira do mês", ou
  // seja, deste mês, ou do que vem se já passou) quanto pra recorrência
  // ("toda primeira sexta-feira do mês").
  const ORDINAL_MAP = {
    primeiro: 1, primeira: 1,
    segundo: 2, segunda: 2,
    terceiro: 3, terceira: 3,
    quarto: 4, quarta: 4,
    quinto: 5, quinta: 5,
    ultimo: -1, ultima: -1,
  };
  const ORDINAL_WORD_ALT = Object.keys(ORDINAL_MAP).sort((a, b) => b.length - a.length).join('|');

  // Acha a data do N-ésimo dia-da-semana `weekday` (0=domingo..6=sábado)
  // de um mês. `ordinal` 1..5, ou -1 pro último. Retorna null quando
  // esse mês não tem um N-ésimo (ex: não existe "5º domingo" em todo mês).
  function nthWeekdayOfMonth(year, monthIndex, weekday, ordinal) {
    if (ordinal === -1) {
      const last = new Date(year, monthIndex + 1, 0);
      let day = last.getDate();
      while (new Date(year, monthIndex, day).getDay() !== weekday) day--;
      return new Date(year, monthIndex, day);
    }
    const first = new Date(year, monthIndex, 1);
    const offsetToFirst = (weekday - first.getDay() + 7) % 7;
    const day = 1 + offsetToFirst + (ordinal - 1) * 7;
    const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
    if (day > daysInMonth) return null;
    return new Date(year, monthIndex, day);
  }

  // Unidades de hora reconhecidas (aceitam variações com/sem espaço,
  // tratadas na regex principal, não aqui).
  const HOUR_UNIT_WORDS = ['h', 'hr', 'hrs', 'hora', 'horas'];

  const RELATIVE_DATE_WORDS = {
    'hoje': 0,
    'hj': 0,
    'amanha': 1,
    'depois de amanha': 2,
    'dps de amanha': 2,
  };

  const MONTH_NAME_MAP = {
    janeiro: 0, jan: 0,
    fevereiro: 1, fev: 1,
    marco: 2, mar: 2,
    abril: 3, abr: 3,
    maio: 4, mai: 4,
    junho: 5, jun: 5,
    julho: 6, jul: 6,
    agosto: 7, ago: 7,
    setembro: 8, set: 8,
    outubro: 9, out: 9,
    novembro: 10, nov: 10,
    dezembro: 11, dez: 11,
  };

  // Fevereiro fica com 29 aqui de propósito: o parser não conhece o ano
  // (logo não sabe se é bissexto), então só rejeita o que é impossível
  // em QUALQUER ano. A validação final (28 vs 29 conforme o ano real)
  // acontece na camada de aplicação, que resolve a data com o ano certo.
  const STATIC_DAYS_IN_MONTH = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

  // ----------------------------------------------------------
  // 3. IDENTIFICAÇÃO DO TIPO DE REGISTRO
  // ----------------------------------------------------------

  const REMINDER_TRIGGERS = [
    'adicionar lembrete',
    'lembrete',
    'lembrar',
    'me lembrar',
  ];

  function splitSegments(rawText) {
    // Múltiplos registros podem vir em linhas separadas OU na mesma
    // linha, um por frase, separados por ponto final ("devocional as
    // 6h seg a sex. trabalho de 9 as 15h seg a sexta.").
    return rawText
      .split(/\n+|\.(?:\s+|$)/)
      .map(s => s.trim())
      .filter(s => s.length > 0);
  }

  function detectRecordType(normalizedSegment) {
    for (const trigger of REMINDER_TRIGGERS) {
      if (normalizedSegment.startsWith(trigger) || normalizedSegment.includes(' ' + trigger + ' ') || normalizedSegment.includes(' ' + trigger)) {
        // "adicionar lembrete X" ou "lembrete X" em qualquer posição inicial
        if (normalizedSegment.indexOf(trigger) <= 2 || normalizedSegment.startsWith(trigger)) {
          return 'lembrete';
        }
      }
    }
    // fallback: procura o token em qualquer posição, mas só como
    // palavra-gatilho explícita, nunca dentro de outra palavra
    const tokens = normalizedSegment.split(' ');
    for (const trigger of REMINDER_TRIGGERS) {
      const triggerTokens = trigger.split(' ');
      for (let i = 0; i <= tokens.length - triggerTokens.length; i++) {
        if (triggerTokens.every((tt, j) => tokens[i + j] === tt)) {
          return 'lembrete';
        }
      }
    }
    return 'atividade';
  }

  // ----------------------------------------------------------
  // 4. IDENTIFICAÇÃO DE HORÁRIO
  // ----------------------------------------------------------

  // Reconhece: 18, 18h, 18 h, 18hrs, 18 hrs, 18 hora, 18 horas, 18:00, 18:30
  // e intervalos: "das 09:00 às 18:00", "22h as 02h", "18h30"
  const TIME_TOKEN_RE = /(\d{1,2})(?:[:h](\d{2}))?\s*(h|hr|hrs|hora|horas)?\b/gi;

  function parseTimeToken(hourStr, minStr) {
    let h = parseInt(hourStr, 10);
    let m = minStr ? parseInt(minStr, 10) : 0;
    if (h > 23 || m > 59) return null;
    return { hour: h, minute: m };
  }

  function formatTime(t) {
    return String(t.hour).padStart(2, '0') + ':' + String(t.minute).padStart(2, '0');
  }

  // ----------------------------------------------------------
  // 4b. HORÁRIOS COLOQUIAIS
  // ----------------------------------------------------------
  // "7 e meia", "quinze pras 8", "meio-dia", "meia-noite"... formas
  // muito comuns na fala que os regex de horário "formal" (extractTimeRange/
  // extractSingleTime) não entendem sozinhos. Checado ANTES deles no
  // fluxo principal — se não checasse antes, "7 e meia" seria lido só
  // como "7h" pelo extractSingleTime (perdendo os 30 minutos) em vez
  // de errar visivelmente, o que é o pior tipo de erro num app de
  // compromissos.
  const MINUTE_WORDS = [
    ['cinquenta e cinco', 55], ['quarenta e cinco', 45], ['vinte e cinco', 25],
    ['trinta e cinco', 35], ['cinquenta', 50], ['quarenta', 40],
    ['quinze', 15], ['trinta', 30], ['meia', 30], ['vinte', 20], ['dez', 10], ['cinco', 5],
  ];
  const MINUTE_WORD_ALT = MINUTE_WORDS.map(w => w[0]).sort((a, b) => b.length - a.length).join('|');

  function minuteWordValue(word) {
    const found = MINUTE_WORDS.find(w => w[0] === word);
    return found ? found[1] : undefined;
  }

  function extractColloquialTime(text) {
    // "meio-dia e meia" / "meia-noite e quinze" (combo com minutos)
    let m = text.match(new RegExp('\\bmeio[\\s-]?dia\\s+e\\s+(' + MINUTE_WORD_ALT + ')\\b'));
    if (m) {
      const min = minuteWordValue(m[1]);
      if (min !== undefined) return { start: { hour: 12, minute: min }, matchedText: m[0] };
    }
    m = text.match(new RegExp('\\bmeia[\\s-]?noite\\s+e\\s+(' + MINUTE_WORD_ALT + ')\\b'));
    if (m) {
      const min = minuteWordValue(m[1]);
      if (min !== undefined) return { start: { hour: 0, minute: min }, matchedText: m[0] };
    }

    // "meio-dia" / "meia-noite" sozinhos
    m = text.match(/\bmeio[\s-]?dia\b/);
    if (m) return { start: { hour: 12, minute: 0 }, matchedText: m[0] };
    m = text.match(/\bmeia[\s-]?noite\b/);
    if (m) return { start: { hour: 0, minute: 0 }, matchedText: m[0] };

    // "quinze pras 8" / "dez pra as 9" / "20 para as 7" (quantos
    // minutos faltam pra bater a hora H)
    m = text.match(new RegExp(
      '\\b(\\d{1,2}|' + MINUTE_WORD_ALT + ')\\s*(?:pras|pra as|pra|paras|para as|para)\\s+(?:as\\s+)?(\\d{1,2})\\b'
    ));
    if (m) {
      const minsBefore = /^\d+$/.test(m[1]) ? parseInt(m[1], 10) : minuteWordValue(m[1]);
      const hour = parseInt(m[2], 10);
      if (minsBefore !== undefined && minsBefore >= 1 && minsBefore <= 59 && hour >= 0 && hour <= 23) {
        let h = hour === 0 ? 23 : hour - 1;
        const min = 60 - minsBefore;
        return { start: { hour: h, minute: min }, matchedText: m[0] };
      }
    }

    // "7 e meia" / "8 e quinze" / "9h e vinte" / "às 7 e meia" (quantos
    // minutos depois da hora H)
    m = text.match(new RegExp('\\b(?:as|às)?\\s*(\\d{1,2})\\s*(?:h|hr|hrs|hora|horas)?\\s+e\\s+(' + MINUTE_WORD_ALT + ')\\b'));
    if (m) {
      const hour = parseInt(m[1], 10);
      const min = minuteWordValue(m[2]);
      if (hour >= 0 && hour <= 23 && min !== undefined) {
        return { start: { hour, minute: min }, matchedText: m[0].trim() };
      }
    }

    return null;
  }

  // Busca um intervalo de horário no formato "das X às Y" ou "X às Y" ou "X-Y"
  function extractTimeRange(text) {
    // formato explícito "das HH às HH" ou "HH às HH"
    const rangeRe = /(?:das\s+)?(\d{1,2})(?::(\d{2}))?\s*(?:h|hr|hrs|hora|horas)?\s*(?:as|às)\s+(\d{1,2})(?::(\d{2}))?\s*(?:h|hr|hrs|hora|horas)?/i;
    const m = text.match(rangeRe);
    if (m) {
      const start = parseTimeToken(m[1], m[2]);
      const end = parseTimeToken(m[3], m[4]);
      if (start && end) {
        return {
          start,
          end,
          matchedText: m[0],
        };
      }
    }
    return null;
  }

  // Busca um único horário: "às 19h", "19h", "19:00", "19".
  // Varre TODOS os candidatos do texto (não só o primeiro): um número
  // solto sem marcador de hora (ex: o "29" de "daqui a 29 dias") não
  // pode fazer a busca desistir antes de achar o horário de verdade
  // mais adiante ("...às 16h"). Candidatos com marcador ("às"/"as" na
  // frente, ou "h"/"hrs"/"horas" no final) têm prioridade; um número
  // solto só é aceito como último recurso, se nada melhor for achado.
  function extractSingleTime(text) {
    const re = /(as|às)?\s*(\d{1,2})(?::(\d{2}))?\s*(h|hr|hrs|hora|horas)?\b/gi;
    let m;
    let fallback = null;
    while ((m = re.exec(text))) {
      const start = parseTimeToken(m[2], m[3]);
      if (!start) continue;
      const hasMarker = !!(m[1] || m[4]);
      if (hasMarker) {
        return { start, matchedText: m[0].trim() };
      }
      if (!fallback) fallback = { start, matchedText: m[0].trim() };
    }
    return fallback;
  }

  // ----------------------------------------------------------
  // 5. IDENTIFICAÇÃO DE DATA
  // ----------------------------------------------------------

  // "primeira quinta-feira do mês", "toda última sexta do mês" etc.
  // `hasRecurrencePrefix` diz se veio com "toda"/"todo" na frente —
  // nesse caso é recorrência mensal; sem o prefixo, é uma data única
  // (o mês atual, ou o que vem se essa ocorrência já passou).
  function matchOrdinalWeekdayPhrase(text) {
    const re = new RegExp(
      '\\b(todo\\s+|toda\\s+)?(' + ORDINAL_WORD_ALT + ')\\s+(' + WEEKDAY_WORD_ALT + ')(?:\\s+feira)?\\s+(?:de cada mes|de todo mes|do mes)\\b'
    );
    const m = text.match(re);
    if (!m) return null;
    const ordinal = ORDINAL_MAP[m[2]];
    const weekday = WEEKDAY_MAP[m[3]];
    if (ordinal === undefined || weekday === undefined) return null;
    return { ordinal, weekday, hasRecurrencePrefix: !!m[1], matchedText: m[0] };
  }

  function escapeRegExp(text) {
    return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  function today(refDate) {
    const d = refDate ? new Date(refDate) : new Date();
    d.setHours(0, 0, 0, 0);
    return d;
  }

  function addDays(date, n) {
    const d = new Date(date);
    d.setDate(d.getDate() + n);
    return d;
  }

  // Retorna { date: Date, matchedText } ou null.
  // ambiguous: true quando "dia N" existe em mais de um mês do trimestre
  // (essa checagem de ambiguidade é feita fora do parser puro, pois
  // depende do calendário/trimestre carregado — aqui só extraímos
  // o número do dia).
  function extractDate(normalizedText, refDate) {
    const base = today(refDate);

    // "depois de amanha" / "dps de amanha" / "dps d amanha" ("d" como
    // abreviação informal de "de" — checar antes de "amanha")
    const depoisAmanhaMatch = normalizedText.match(/\b(?:depois|dps)\s+d(?:e)?\s+amanha\b/);
    if (depoisAmanhaMatch) {
      return { date: addDays(base, 2), matchedText: depoisAmanhaMatch[0], kind: 'relative' };
    }
    if (/\bamanha\b/.test(normalizedText)) {
      return { date: addDays(base, 1), matchedText: 'amanha', kind: 'relative' };
    }
    if (/\bhoje\b/.test(normalizedText) || /\bhj\b/.test(normalizedText)) {
      return { date: addDays(base, 0), matchedText: 'hoje', kind: 'relative' };
    }

    // "daqui a X dias" / "daqui X dias" (o "a" é opcional — bem comum
    // escrever sem) / "daq" e "daki" como abreviação/grafia fonética
    // informal de "daqui"
    const daquiRe = /\b(?:daqui|daq|daki)\s+(?:a\s+)?(\d+)\s*dias?\b/;
    const daquiMatch = normalizedText.match(daquiRe);
    if (daquiMatch) {
      const n = parseInt(daquiMatch[1], 10);
      return { date: addDays(base, n), matchedText: daquiMatch[0], kind: 'relative-n', n };
    }

    // "dia N de <mês por extenso>" ou "N de <mês>" — data explícita com
    // mês nomeado. Precisa vir ANTES do "dia N" puro, senão um mês
    // explícito acaba sendo tratado como ambíguo por engano.
    const namedMonthRe = /\b(?:dia )?(\d{1,2}) de (janeiro|jan|fevereiro|fev|marco|mar|abril|abr|maio|mai|junho|jun|julho|jul|agosto|ago|setembro|set|outubro|out|novembro|nov|dezembro|dez)\b/;
    const namedMonthMatch = normalizedText.match(namedMonthRe);
    if (namedMonthMatch) {
      const day = parseInt(namedMonthMatch[1], 10);
      const monthIndex = MONTH_NAME_MAP[namedMonthMatch[2]];
      const maxDay = STATIC_DAYS_IN_MONTH[monthIndex];
      if (day < 1 || day > maxDay) {
        return { invalid: true, reason: 'dia-inexistente', day, month: monthIndex + 1, matchedText: namedMonthMatch[0] };
      }
      return { day, month: monthIndex + 1, matchedText: namedMonthMatch[0], kind: 'explicit' };
    }

    // "dia N" — dia explícito do mês (sem mês definido; ambiguidade
    // resolvida em camada superior que conhece o trimestre). Não vale
    // quando faz parte de um "exceto dia N" (isso é tratado à parte,
    // dentro da recorrência, não como a data principal do cadastro).
    const diaRe = /(?<!exceto )(?<!exceto o )(?<!menos )(?<!menos o )\bdia (\d{1,2})\b/;
    const diaMatch = normalizedText.match(diaRe);
    if (diaMatch) {
      const day = parseInt(diaMatch[1], 10);
      if (day >= 1 && day <= 31) {
        return { day, matchedText: diaMatch[0], kind: 'day-only' };
      }
      // dia > 31 não existe em nenhum mês — inválido, não ambíguo
      return { invalid: true, reason: 'dia-inexistente', day, matchedText: diaMatch[0] };
    }

    // "DD/MM"
    const slashRe = /\b(\d{1,2})\/(\d{1,2})\b/;
    const slashMatch = normalizedText.match(slashRe);
    if (slashMatch) {
      const day = parseInt(slashMatch[1], 10);
      const month = parseInt(slashMatch[2], 10);
      if (month < 1 || month > 12) {
        return { invalid: true, reason: 'mes-inexistente', day, month, matchedText: slashMatch[0] };
      }
      const maxDay = STATIC_DAYS_IN_MONTH[month - 1];
      if (day < 1 || day > maxDay) {
        return { invalid: true, reason: 'dia-inexistente', day, month, matchedText: slashMatch[0] };
      }
      return { day, month, matchedText: slashMatch[0], kind: 'explicit' };
    }

    // Dia da semana citado sozinho (ex: "sexta", "academia sexta às
    // 18h") — entendido como a próxima ocorrência desse dia (hoje
    // mesmo, se hoje já for esse dia da semana). Não vale quando a
    // frase é claramente uma recorrência ("toda sexta", "segunda a
    // sexta", "tercas e quintas") — nesses casos extractRecurrence já
    // assume o controle e a atividade se repete em vez de acontecer
    // uma vez só.
    if (!extractRecurrence(normalizedText, refDate)) {
      // "sexta que vem" / "sexta q vem" — ambíguo de propósito: pode
      // significar a sexta mais próxima OU a de depois (comum as duas
      // leituras na fala informal). Em vez de chutar, devolvemos as
      // duas datas candidatas pra quem chamar (interpretSegment/app.js)
      // perguntar qual é. Isso também garante que a frase inteira
      // ("sexta que vem") seja removida do nome depois, não só "sexta".
      const queVemMatch = normalizedText.match(new RegExp(
        '\\b(' + WEEKDAY_WORD_ALT + ')(?:\\s+feira)?\\s+(?:que\\s+vem|q\\s+vem)\\b'
      ));
      if (queVemMatch) {
        const dayIndex = WEEKDAY_MAP[queVemMatch[1]];
        if (dayIndex !== undefined) {
          const base = today(refDate);
          let nearOffset = (dayIndex - base.getDay() + 7) % 7;
          if (nearOffset === 0) nearOffset = 7;
          return {
            weekday: dayIndex,
            nearDate: addDays(base, nearOffset),
            farDate: addDays(base, nearOffset + 7),
            matchedText: queVemMatch[0],
            kind: 'weekday-que-vem',
          };
        }
      }

      const ordinalPhrase = matchOrdinalWeekdayPhrase(normalizedText);
      if (ordinalPhrase) {
        const base = today(refDate);
        let resolved = nthWeekdayOfMonth(base.getFullYear(), base.getMonth(), ordinalPhrase.weekday, ordinalPhrase.ordinal);
        if (!resolved || resolved < base) {
          const nextMonth = new Date(base.getFullYear(), base.getMonth() + 1, 1);
          resolved = nthWeekdayOfMonth(nextMonth.getFullYear(), nextMonth.getMonth(), ordinalPhrase.weekday, ordinalPhrase.ordinal);
        }
        if (resolved) {
          return { date: resolved, matchedText: ordinalPhrase.matchedText, kind: 'relative' };
        }
      }

      const weekdayMatch = normalizedText.match(new RegExp('\\b(' + WEEKDAY_WORD_ALT + ')(?:\\s+feira)?\\b'));
      if (weekdayMatch) {
        const dayIndex = WEEKDAY_MAP[weekdayMatch[1]];
        if (dayIndex !== undefined) {
          const base = today(refDate);
          let offset = (dayIndex - base.getDay() + 7) % 7;
          if (offset === 0) offset = 7; // "terça" dita numa terça-feira é a terça que vem, não hoje
          return { date: addDays(base, offset), matchedText: weekdayMatch[0], kind: 'relative' };
        }
      }
    }

    return null;
  }

  // Expressões vagas — não devem gerar interpretação de data
  const VAGUE_DATE_EXPRESSIONS = [
    'final do mes',
    'mais para frente',
    'quando der',
    'depois', // isolado, sem "de amanha"
  ];
  // "semana que vem" / "semana q vem" ("q" abrevia "que", bem comum)
  const VAGUE_DATE_PATTERNS = [
    /\bsemana\s+(?:que|q)\s+vem\b/,
    /\bmes\s+(?:que|q)\s+vem\b/,
  ];

  function containsVagueDateExpression(normalizedText) {
    // "depois"/"dps" isolado só conta se não fizer parte de "depois de
    // amanha"/"dps de amanha"/"dps d amanha"
    const depoisAmanhaRe = /\b(?:depois|dps)\s+d(?:e)?\s+amanha\b/;
    if (depoisAmanhaRe.test(normalizedText)) {
      const withoutValid = normalizedText.replace(depoisAmanhaRe, '');
      if (/\b(?:depois|dps)\b/.test(withoutValid)) return true;
    } else if (/\b(?:depois|dps)\b/.test(normalizedText)) {
      return true;
    }
    for (const pattern of VAGUE_DATE_PATTERNS) {
      if (pattern.test(normalizedText)) return true;
    }
    for (const expr of VAGUE_DATE_EXPRESSIONS) {
      if (expr === 'depois') continue; // já tratado acima
      if (normalizedText.includes(expr)) return true;
    }
    return false;
  }

  // ----------------------------------------------------------
  // 6. IDENTIFICAÇÃO DE REPETIÇÃO
  // ----------------------------------------------------------

  // Retorna um objeto de recorrência ou null.
  // Resolve "dia N" pra data concreta mais próxima (hoje ou depois),
  // preferindo o mês atual e só indo pro seguinte se o dia já passou
  // neste mês. Usado só pelo "exceto dia N" — como é uma exceção
  // dentro de uma recorrência (não a data principal do compromisso),
  // não vale a pena abrir toda a interação de "qual mês você quis
  // dizer" só pra isso; pega a ocorrência mais próxima direto.
  function resolveNearestDay(day, refDate) {
    const ref = today(refDate);
    for (let offset = 0; offset <= 1; offset++) {
      const y = ref.getFullYear();
      const m = ref.getMonth() + offset;
      const daysInMonth = new Date(y, m + 1, 0).getDate();
      if (day > daysInMonth) continue;
      const candidate = new Date(y, m, day);
      if (candidate >= ref) return candidate;
    }
    return null;
  }

  // "seg a sexta exceto quinta" / "todos os dias exceto sabado e
  // domingo" / "todos os dias menos sabado e domingo" ("menos" é
  // sinônimo informal comum de "exceto") — tira dia(s) específico(s)
  // de uma recorrência semanal (ou diária, que vira semanal com os
  // outros 6 dias). Reaproveita o mesmo detector de lista de dias
  // usado em todo o resto do parser, então aceita as mesmas variações
  // ("exceto quinta e sexta", "exceto quintas feiras", "exceto
  // qui"...). Também aceita "exceto dia N" pra excluir uma DATA
  // específica (não um dia da semana fixo) — ex: "toda segunda exceto
  // dia 15", quando só aquele mês tem um feriado ou compromisso que
  // atrapalha.
  function applyExceptions(recurrence, normalizedText, refDate) {
    if (!recurrence) return recurrence;
    if (recurrence.type !== 'weekly' && recurrence.type !== 'daily') return recurrence;

    const keywordMatch = normalizedText.match(/\b(exceto|menos)\b/);
    if (!keywordMatch) return recurrence;
    const idx = keywordMatch.index;
    const keywordLen = keywordMatch[0].length;
    const afterExceto = normalizedText.slice(idx + keywordLen);
    const baseDays = recurrence.type === 'daily' ? [0, 1, 2, 3, 4, 5, 6] : recurrence.days;

    // "exceto dia N" / "menos dia N" (data específica, não dia da semana)
    const dayNumMatch = afterExceto.match(/^\s*(?:o\s+)?dia\s+(\d{1,2})\b/);
    if (dayNumMatch) {
      const day = parseInt(dayNumMatch[1], 10);
      const exceptionDate = resolveNearestDay(day, refDate);
      if (!exceptionDate) return recurrence; // dia inválido (ex: 31 sem mês válido por perto) — ignora o "exceto"
      const exceptoMatchedText = normalizedText.slice(idx, idx + keywordLen + dayNumMatch[0].length);
      return {
        type: 'weekly', days: baseDays, matchedText: recurrence.matchedText,
        exceptoMatchedText, exceptionDates: [exceptionDate],
      };
    }

    // "exceto quinta" / "menos quinta e sexta" (dia(s) da semana fixos)
    const exceptWl = extractWeekdayList(afterExceto);
    if (!exceptWl) return recurrence;
    const exceptSet = new Set(exceptWl.days);
    const days = baseDays.filter(d => !exceptSet.has(d));
    if (days.length === 0) return recurrence; // ficaria sem nenhum dia: ignora o "exceto"

    const dayStartInAfter = afterExceto.indexOf(exceptWl.matchedText);
    const exceptoEnd = idx + keywordLen + dayStartInAfter + exceptWl.matchedText.length;
    const exceptoMatchedText = normalizedText.slice(idx, exceptoEnd);

    return { type: 'weekly', days, matchedText: recurrence.matchedText, exceptoMatchedText };
  }

  function extractRecurrence(normalizedText, refDate) {
    // "de 15 em 15 dias" / "a cada N dias" / "a cada N semanas" /
    // "quinzenal(mente)" / "dia sim, dia não" — recorrência por
    // intervalo fixo de dias, contado a partir de quando a série
    // começa. Muito comum pra remédio e contas.
    const deNemNMatch = normalizedText.match(/\bde\s+(\d{1,3})\s+em\s+\1\s+dias?\b/);
    if (deNemNMatch) {
      const n = parseInt(deNemNMatch[1], 10);
      if (n >= 1) return { type: 'interval', everyDays: n, matchedText: deNemNMatch[0] };
    }
    const aCadaDiasMatch = normalizedText.match(/\ba cada\s+(\d{1,3})\s+dias?\b/);
    if (aCadaDiasMatch) {
      const n = parseInt(aCadaDiasMatch[1], 10);
      if (n >= 1) return { type: 'interval', everyDays: n, matchedText: aCadaDiasMatch[0] };
    }
    const aCadaSemanasMatch = normalizedText.match(/\ba cada\s+(\d{1,3})\s+semanas?\b/);
    if (aCadaSemanasMatch) {
      const n = parseInt(aCadaSemanasMatch[1], 10);
      if (n >= 1) return { type: 'interval', everyDays: n * 7, matchedText: aCadaSemanasMatch[0] };
    }
    const quinzenalMatch = normalizedText.match(/\bquinzenal(?:mente)?\b/);
    if (quinzenalMatch) {
      return { type: 'interval', everyDays: 14, matchedText: quinzenalMatch[0] };
    }
    const diaSimDiaNaoMatch = normalizedText.match(/\bdia sim,?\s*dia nao\b/);
    if (diaSimDiaNaoMatch) {
      return { type: 'interval', everyDays: 2, matchedText: diaSimDiaNaoMatch[0] };
    }

    // "toda primeira sexta-feira do mês" / "todo último domingo do mês"
    const ordinalPhrase = matchOrdinalWeekdayPhrase(normalizedText);
    if (ordinalPhrase && ordinalPhrase.hasRecurrencePrefix) {
      return { type: 'monthly-weekday', weekday: ordinalPhrase.weekday, ordinal: ordinalPhrase.ordinal, matchedText: ordinalPhrase.matchedText };
    }

    // "todos os dias" / "todo dia"
    if (/\btodos os dias\b/.test(normalizedText) || /\btodo dia\b(?!\s+\d)/.test(normalizedText)) {
      return applyExceptions({ type: 'daily', matchedText: 'todos os dias' }, normalizedText, refDate);
    }

    // "todo dia N" (recorrência mensal em um dia fixo)
    const todoDiaN = normalizedText.match(/\btodo dia (\d{1,2})\b/);
    if (todoDiaN) {
      return { type: 'monthly-day', day: parseInt(todoDiaN[1], 10), matchedText: todoDiaN[0] };
    }

    // "segunda a sexta" / "de segunda a sexta" (intervalo de dias)
    const rangeRe = /\b(?:de\s+)?(segunda|terca|quarta|quinta|sexta|sabado|domingo|seg|ter|qua|qui|sex|sab|dom)\s+a\s+(segunda|terca|quarta|quinta|sexta|sabado|domingo|seg|ter|qua|qui|sex|sab|dom)\b/;
    const rangeMatch = normalizedText.match(rangeRe);
    if (rangeMatch) {
      const startDay = WEEKDAY_MAP[rangeMatch[1]];
      const endDay = WEEKDAY_MAP[rangeMatch[2]];
      const days = [];
      let d = startDay;
      // percorre ciclicamente de startDay até endDay
      while (true) {
        days.push(d);
        if (d === endDay) break;
        d = (d + 1) % 7;
        if (days.length > 7) break; // segurança
      }
      return applyExceptions({ type: 'weekly', days, matchedText: rangeMatch[0] }, normalizedText, refDate);
    }

    // "toda segunda" / "todas as segundas" / "nas segundas e quartas" /
    // "segundas quartas e sextas" (sem prefixo nenhum, quando são 2+
    // dias — um dia sozinho sem prefixo fica pra extractDate tratar
    // como data única, não recorrência: "academia sexta às 18h" é UM
    // compromisso na sexta que vem, não uma recorrência semanal).
    const weekdayList = extractWeekdayList(normalizedText);
    if (weekdayList) {
      const strongPrefix = /^(toda|todas|nas|nos)\b/.test(weekdayList.prefixText);
      if (strongPrefix || weekdayList.days.length >= 2) {
        return applyExceptions({ type: 'weekly', days: weekdayList.days, matchedText: weekdayList.matchedText }, normalizedText, refDate);
      }
    }

    return null;
  }

  // ----------------------------------------------------------
  // 7. FUNÇÃO PRINCIPAL: interpretar um segmento
  // ----------------------------------------------------------

  // `forceType` ('atividade' ou 'lembrete'), quando informado, decide o
  // tipo direto — sem precisar da palavra-gatilho ("lembrete") no
  // texto. É o que permite os dois botões da UI (mandar ordem / marcar
  // lembrete) definirem a intenção em vez do usuário ter que lembrar
  // de digitar "lembrete".
  function interpretSegment(rawSegment, refDate, forceType) {
    const normalized = normalize(rawSegment);
    const type = forceType || detectRecordType(normalized);

    const result = {
      type,
      raw: rawSegment,
      normalized,
      missing: [],
    };

    // --- LEMBRETE ---
    if (type === 'lembrete') {
      // remove o gatilho para sobrar o texto do lembrete
      let textPart = normalized;
      for (const trigger of REMINDER_TRIGGERS) {
        textPart = textPart.replace(new RegExp('\\b' + trigger + '\\b', 'g'), ' ');
      }

      const dateInfo = extractDate(textPart, refDate);
      const vague = containsVagueDateExpression(textPart);

      // remove trecho de data do texto para sobrar só o conteúdo do lembrete
      let remainderText = rawSegment; // preserva texto original para o nome
      // (a extração fina do "nome" é feita depois de remover tokens
      // reconhecidos; aqui fazemos uma extração simples)

      if (dateInfo && dateInfo.invalid) {
        result.dateInvalid = dateInfo;
      } else if (!dateInfo || vague) {
        result.missing.push('data');
      } else {
        result.date = dateInfo;
      }

      // Nome do lembrete = texto original sem o gatilho e sem a
      // expressão de data reconhecida (mantendo capitalização original)
      let nameText = rawSegment;
      const triggerRe = /adicionar lembrete|lembrete|lembrar|me lembrar/i;
      nameText = nameText.replace(triggerRe, '').trim();
      if (dateInfo && dateInfo.matchedText) {
        // remoção best-effort (case-insensitive, sem acento) — aplicada
        // sobre a normalizada seria mais segura; aqui simplificamos
        const escaped = dateInfo.matchedText.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        nameText = nameText.replace(new RegExp(escaped, 'i'), '').trim();
      }
      nameText = nameText.replace(/^["'“”\-:,]+|["'“”\-:,]+$/g, '').trim();
      result.name = nameText || null;
      if (!result.name) result.missing.push('texto do lembrete');

      return result;
    }

    // --- ATIVIDADE ---
    const vague = containsVagueDateExpression(normalized);
    const dateInfo = vague ? null : extractDate(normalized, refDate);

    // Remove o trecho de data já identificado antes de procurar horário
    // e repetição, para que um número de dia (ex: "dia 4") não seja
    // confundido com um horário (ex: "4" interpretado como "04:00").
    let searchText = normalized;
    if (dateInfo && dateInfo.matchedText) {
      searchText = searchText.replace(dateInfo.matchedText, ' ').replace(/\s+/g, ' ').trim();
    }

    const recurrence = extractRecurrence(searchText, refDate);

    // "toda semana" / "todas as semanas" sem dizer qual dia: reconhecido,
    // mas incompleto — não dá pra montar uma recorrência sem saber o
    // dia. Marcado à parte (não vira uma recorrência de verdade) pra
    // pedir o dia certo depois, em vez de deixar o texto sujo grudado
    // no nome ou travar pedindo "data" sem dizer o motivo.
    let semanaSemDiaMatch = null;
    if (!recurrence) {
      semanaSemDiaMatch = searchText.match(/\btoda[s]?(?:\s+as)?\s+semana[s]?\b/);
      if (semanaSemDiaMatch) result.recurrenceIncomplete = 'weekly-no-day';
    }

    // Se a recorrência tem um "exceto ..." (dia da semana ou "exceto
    // dia N"), tira esse trecho antes de procurar horário — senão um
    // número dentro dele (ex: o "3" de "exceto dia 3") pode ser lido
    // junto com outro número como se fosse um intervalo de horário.
    let timeSearchText = searchText;
    if (recurrence && recurrence.exceptoMatchedText) {
      timeSearchText = timeSearchText.replace(recurrence.exceptoMatchedText, ' ').replace(/\s+/g, ' ').trim();
    }
    const colloquialTime = extractColloquialTime(timeSearchText);
    const timeRange = colloquialTime ? null : extractTimeRange(timeSearchText);
    const singleTime = (colloquialTime || timeRange) ? null : extractSingleTime(timeSearchText);

    if (dateInfo && dateInfo.invalid) {
      result.dateInvalid = dateInfo;
      result.missing.push('data');
    } else if (!dateInfo && !recurrence) {
      result.missing.push('data');
    } else {
      result.date = dateInfo;
      result.recurrence = recurrence;
    }

    if (colloquialTime) {
      result.time = { start: colloquialTime.start };
    } else if (timeRange) {
      result.time = { start: timeRange.start, end: timeRange.end };
    } else if (singleTime) {
      result.time = { start: singleTime.start };
    } else {
      result.missing.push('horario');
    }

    // Nome da atividade: texto original menos os trechos reconhecidos.
    // Estratégia: remove do texto ORIGINAL (preservando capitalização)
    // os trechos correspondentes aos matches encontrados na versão
    // normalizada, usando os "matchedText" como referência aproximada.
    let nameText = rawSegment;
    const toRemove = [];
    if (dateInfo && dateInfo.matchedText) toRemove.push(dateInfo.matchedText);
    if (recurrence && recurrence.matchedText) toRemove.push(recurrence.matchedText);
    if (recurrence && recurrence.exceptoMatchedText) toRemove.push(recurrence.exceptoMatchedText);
    if (semanaSemDiaMatch) toRemove.push(semanaSemDiaMatch[0]);
    if (timeRange) toRemove.push(timeRange.matchedText);
    if (singleTime) toRemove.push(singleTime.matchedText);
    if (colloquialTime) toRemove.push(colloquialTime.matchedText);

    // remove usando busca sem acento/case para achar a posição no texto original
    let normRemainder = normalized;
    for (const piece of toRemove) {
      if (!piece) continue;
      // Também engole um conector solto logo ANTES do trecho reconhecido
      // (ex: "de todas as tercas feiras" — o "de" também some junto).
      // Importante: só faz isso colado ao trecho removido, nunca em
      // qualquer "de/do/da" perdido no resto do texto — senão corta
      // conectores que fazem parte de verdade do nome da atividade
      // ("aula DE inglês", "conta DE luz", "reunião DE diretoria").
      const withConnectorRe = new RegExp('\\b(?:das|de|do|da|em|no|na|ate)\\s+' + escapeRegExp(piece));
      if (withConnectorRe.test(normRemainder)) {
        normRemainder = normRemainder.replace(withConnectorRe, ' ');
      } else {
        normRemainder = normRemainder.replace(piece, ' ');
      }
    }
    normRemainder = normRemainder.replace(/\s+/g, ' ').trim();

    // Como normRemainder já perdeu a capitalização original, tentamos
    // reconstituir o nome a partir do texto original removendo os
    // mesmos tokens (aproximação por palavras).
    const remainderTokens = normRemainder.split(' ').filter(Boolean);
    const rawTokens = rawSegment.split(/\s+/);
    const rawNormTokens = rawTokens.map(t => normalize(t));
    const nameTokens = [];
    let ri = 0;
    for (let i = 0; i < rawTokens.length; i++) {
      if (ri < remainderTokens.length && rawNormTokens[i] === remainderTokens[ri]) {
        nameTokens.push(rawTokens[i]);
        ri++;
      }
    }
    result.name = nameTokens.join(' ').trim() || null;
    if (!result.name) result.missing.push('nome da atividade');

    return result;
  }

  function interpretMessage(rawMessage, refDate, forceType) {
    const segments = splitSegments(rawMessage);
    return segments.map(seg => interpretSegment(seg, refDate, forceType));
  }

  return {
    normalize,
    detectRecordType,
    extractDate,
    extractRecurrence,
    extractTimeRange,
    extractSingleTime,
    containsVagueDateExpression,
    interpretSegment,
    interpretMessage,
    formatTime,
    WEEKDAY_MAP,
    nthWeekdayOfMonth,
    extractWeekdayList,
    weekdayIndexFromUnit,
    extractColloquialTime,
  };
});
