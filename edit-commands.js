// ============================================================
// S.txt — Comandos de edição por linguagem natural
// ============================================================
// Reconhece frases como "excluir trabalho dos sábados e domingos",
// "cancelar academia a partir de amanhã", "renomear trabalho para
// home office", "mudar horário de trabalho para 10h" — e devolve uma
// descrição estruturada do que fazer. A resolução contra os registros
// salvos (achar QUAL atividade "trabalho" é) e a execução em si ficam
// numa camada acima (app.js), que tem acesso ao store.

(function (root, factory) {
  let Parser;
  if (typeof module === 'object' && module.exports) {
    Parser = require('./parser.js');
    module.exports = factory(Parser);
  } else {
    root.STXTEditCommands = factory(root.STXTParser);
  }
})(typeof self !== 'undefined' ? self : this, function (Parser) {

  const REMOVE_VERBS = ['excluir', 'remover', 'tirar', 'cancelar', 'apagar', 'deletar'];
  const EDIT_VERBS = ['mudar', 'alterar', 'trocar', 'atualizar', 'editar'];
  const RENAME_VERBS = ['renomear'];

  // Lista de dias da semana + plurais, ordenada da mais longa pra mais
  // curta (evita que uma abreviação de 3 letras "vença" por engano
  // uma alternativa mais específica na hora do regex tentar casar).
  const DAY_WORD_ALT = Object.keys(Parser.WEEKDAY_MAP)
    .concat(Object.keys(Parser.WEEKDAY_MAP).map(w => w + 's'))
    .sort((a, b) => b.length - a.length)
    .join('|');

  function weekdayFromWord(word) {
    if (Parser.WEEKDAY_MAP[word] !== undefined) return Parser.WEEKDAY_MAP[word];
    return Parser.WEEKDAY_MAP[word.replace(/s$/, '')];
  }

  function levenshtein(a, b) {
    const dp = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
    for (let i = 0; i <= a.length; i++) dp[i][0] = i;
    for (let j = 0; j <= b.length; j++) dp[0][j] = j;
    for (let i = 1; i <= a.length; i++) {
      for (let j = 1; j <= b.length; j++) {
        dp[i][j] = a[i - 1] === b[j - 1] ? dp[i - 1][j - 1] : 1 + Math.min(dp[i - 1][j], dp[i][j - 1], dp[i - 1][j - 1]);
      }
    }
    return dp[a.length][b.length];
  }

  function detectVerb(normalized) {
    const m = normalized.match(/^(\S+)\s*(.*)$/);
    if (!m) return null;
    const firstWord = m[1];
    const rest = m[2].trim();
    const all = [
      ...REMOVE_VERBS.map(v => ({ v, category: 'remove' })),
      ...EDIT_VERBS.map(v => ({ v, category: 'edit' })),
      ...RENAME_VERBS.map(v => ({ v, category: 'rename' })),
    ];

    // Match exato primeiro
    for (const { v, category } of all) {
      if (firstWord === v) return { category, verb: v, rest };
    }
    // Tolera 1 pequeno erro de digitação em verbos com 5+ letras (evita
    // falso positivo em palavras curtas, onde 1 letra de diferença já
    // muda o sentido inteiro)
    let best = null;
    for (const { v, category } of all) {
      if (v.length < 5) continue;
      const dist = levenshtein(firstWord, v);
      if (dist <= 1 && (!best || dist < best.dist)) {
        best = { category, verb: v, rest, dist };
      }
    }
    return best ? { category: best.category, verb: best.verb, rest: best.rest } : null;
  }

  // "finais de semana" | intervalo "segunda a sexta" | lista "sábados
  // e domingos" / "terça, quarta e quinta"
  function extractWeekdayPhrase(text) {
    const weekend = text.match(/\b(finais? de semana|fim de semana|fds)\b/);
    if (weekend) return { days: [0, 6], matchedText: weekend[0] };

    const rangeRe = new RegExp('\\b(?:de )?(' + DAY_WORD_ALT + ')\\s+a\\s+(' + DAY_WORD_ALT + ')\\b');
    const rangeMatch = text.match(rangeRe);
    if (rangeMatch) {
      const startDay = weekdayFromWord(rangeMatch[1]);
      const endDay = weekdayFromWord(rangeMatch[2]);
      if (startDay !== undefined && endDay !== undefined) {
        const days = [];
        let d = startDay;
        let guard = 0;
        while (guard < 8) {
          days.push(d);
          if (d === endDay) break;
          d = (d + 1) % 7;
          guard++;
        }
        return { days, matchedText: rangeMatch[0] };
      }
    }

    // Lista de dias (com ou sem prefixo, singular/plural, com/sem
    // "feira(s)") — reaproveita o mesmo detector usado no cadastro,
    // pra reconhecer as mesmas variações de escrita nos dois lugares
    // (ex: "tercas feiras", "seg qua e sex").
    const wl = Parser.extractWeekdayList(text);
    if (wl) {
      // O parser.js só reconhece "toda(s)/nas/nos/na/no/aos/as" como
      // prefixo (pra não confundir recorrência com data única em
      // OUTROS contextos). Aqui, num comando de edição, também
      // engolimos preposições de conexão soltas ("dos", "das", "do",
      // "da", "de", "em") que sobrariam grudadas no nome do alvo.
      const idx = text.indexOf(wl.matchedText);
      const before = text.slice(0, idx).replace(/\s+$/, '');
      const connMatch = before.match(/(?:de|do|da|dos|das|em)\s*$/);
      const matchedText = connMatch ? text.slice(before.length - connMatch[0].length, idx) + wl.matchedText : wl.matchedText;
      return { days: wl.days, matchedText };
    }
    return null;
  }

  function stripLeadingPrepositions(text) {
    return text.replace(/^(de|do|da|dos|das|no|na|nos|nas|aos|as|o|a)\s+/, '').trim();
  }

  // ------------------------------------------------------------
  // Função principal
  // ------------------------------------------------------------
  function parseEditCommand(rawText, refDate) {
    const normalized = Parser.normalize(rawText);
    const verbInfo = detectVerb(normalized);
    if (!verbInfo) return null;
    const rest = verbInfo.rest;
    if (!rest) return null;

    // --- RENOMEAR: "renomear X para Y" ---
    if (verbInfo.category === 'rename') {
      const m = rest.match(/^(.+?)\s+(?:para|pra)\s+(.+)$/);
      if (!m) return null;
      return { action: 'rename', targetPhrase: m[1].trim(), newName: m[2].trim(), raw: rawText };
    }

    // --- EDITAR: horário ou prioridade ---
    if (verbInfo.category === 'edit') {
      const timeM = rest.match(/^(?:o )?hor[aá]rio\s+d[eoa]\s+(.+?)\s+(?:para|pra)\s+(.+)$/)
        || rest.match(/^(?:a )?hora\s+d[eoa]\s+(.+?)\s+(?:para|pra)\s+(.+)$/);
      if (timeM) {
        const targetPhraseRaw = timeM[1].trim();
        const valueText = timeM[2].trim();
        const t = Parser.extractTimeRange(valueText) || Parser.extractSingleTime(valueText);

        // Se o alvo menciona dias da semana específicos (ex: "estudar
        // de todas as tercas feiras"), a mudança de horário vale só
        // pras ocorrências desses dias, não pra série inteira.
        const wl = Parser.extractWeekdayList(targetPhraseRaw);
        let targetPhrase = targetPhraseRaw;
        let days = null;
        if (wl) {
          targetPhrase = targetPhraseRaw.replace(wl.matchedText, ' ').replace(/\s+/g, ' ').trim();
          targetPhrase = targetPhrase.replace(/^(de|do|da|dos|das|em|no|na|nos|nas|aos|as)\b\s*/, '');
          targetPhrase = targetPhrase.replace(/\s+(de|do|da|dos|das|em|no|na|nos|nas|aos|as)$/, '');
          targetPhrase = targetPhrase.trim();
          days = wl.days;
        }

        if (!t) return { action: 'edit-time', targetPhrase, days, invalidValue: true, raw: rawText };
        return {
          action: 'edit-time', targetPhrase,
          newTime: t.end ? { start: t.start, end: t.end } : { start: t.start },
          days,
          raw: rawText,
        };
      }

      const prioM = rest.match(/^prioridade\s+d[eoa]\s+(.+?)\s+(?:para|pra)\s+(.+)$/);
      if (prioM) {
        const targetPhrase = prioM[1].trim();
        const valueText = prioM[2].trim();
        const validPriorities = ['nenhuma', 'baixa', 'media', 'média', 'alta'];
        const found = validPriorities.find(p => valueText.includes(p));
        const newPriority = found === 'média' ? 'media' : found;
        if (!newPriority) return { action: 'edit-priority', targetPhrase, invalidValue: true, raw: rawText };
        return { action: 'edit-priority', targetPhrase, newPriority, raw: rawText };
      }

      return null; // verbo de edição sem "horário"/"hora"/"prioridade" reconhecido — não é um comando que sabemos tratar
    }

    // --- REMOVER (excluir/remover/tirar/cancelar/apagar/deletar) ---

    // "a partir de <data>" / "de agora em diante" → encerra a série dali pra frente
    const agoraEmDiante = rest.match(/\bde agora em diante\b/);
    const aPartirDe = rest.match(/\ba partir d[eo]s?\s+(.+)$/);
    if (agoraEmDiante || aPartirDe) {
      const matchedText = agoraEmDiante ? agoraEmDiante[0] : aPartirDe[0];
      const targetPhrase = rest.slice(0, rest.indexOf(matchedText)).trim();
      let fromDateInfo;
      if (agoraEmDiante) {
        fromDateInfo = { kind: 'relative', date: refDate ? new Date(refDate) : new Date() };
      } else {
        fromDateInfo = Parser.extractDate(aPartirDe[1], refDate);
      }
      if (!fromDateInfo || fromDateInfo.invalid) {
        return { action: 'end-series', targetPhrase, invalidValue: true, raw: rawText };
      }
      return { action: 'end-series', targetPhrase, fromDateInfo, raw: rawText };
    }

    // dias da semana → remove esses dias de uma série recorrente
    const weekdayPhrase = extractWeekdayPhrase(rest);
    if (weekdayPhrase) {
      const targetPhrase = rest.replace(weekdayPhrase.matchedText, ' ').replace(/\s+/g, ' ').trim();
      return { action: 'remove-weekdays', targetPhrase, days: weekdayPhrase.days, raw: rawText };
    }

    // data específica (hoje/amanhã/dia N/DD-MM/nome de mês) → exclui só aquela ocorrência
    const dateInfo = Parser.extractDate(rest, refDate);
    if (dateInfo && !dateInfo.invalid) {
      const targetPhrase = rest.replace(dateInfo.matchedText, ' ').replace(/\s+/g, ' ').trim();
      return { action: 'remove-occurrence', targetPhrase, dateInfo, raw: rawText };
    }
    if (dateInfo && dateInfo.invalid) {
      const targetPhrase = rest.replace(dateInfo.matchedText, ' ').replace(/\s+/g, ' ').trim();
      return { action: 'remove-occurrence', targetPhrase, dateInvalid: dateInfo, raw: rawText };
    }

    // nada mais específico → exclui a atividade/série inteira
    return { action: 'remove-all', targetPhrase: stripLeadingPrepositions(rest), raw: rawText };
  }

  return { parseEditCommand, extractWeekdayPhrase, weekdayFromWord };
});
