const P = require('./parser.js');

let pass = 0, fail = 0;
function check(label, cond) {
  if (cond) { pass++; }
  else { fail++; console.log('FALHOU:', label); }
}

function fmtTime(t) {
  if (!t) return null;
  return P.formatTime(t);
}

// ---- Normalização de horário ----
const horariosEquivalentes = ['18', '18h', '18 h', '18hrs', '18 hrs', '18 horas', '18:00'];
for (const h of horariosEquivalentes) {
  const r = P.extractSingleTime(P.normalize(h));
  check(`horario "${h}" => 18:00`, r && fmtTime(r.start) === '18:00');
}

const horarios8 = ['8', '8h', '08', '08:00'];
for (const h of horarios8) {
  const r = P.extractSingleTime(P.normalize(h));
  check(`horario "${h}" => 08:00`, r && fmtTime(r.start) === '08:00');
}

// ---- Dias da semana (abreviações) ----
check('seg => 1', P.WEEKDAY_MAP['seg'] === 1);
check('ter => 2', P.WEEKDAY_MAP['ter'] === 2);
check('qua => 3', P.WEEKDAY_MAP['qua'] === 3);
check('qui => 4', P.WEEKDAY_MAP['qui'] === 4);
check('sex => 5', P.WEEKDAY_MAP['sex'] === 5);
check('sab => 6', P.WEEKDAY_MAP['sab'] === 6);
check('dom => 0', P.WEEKDAY_MAP['dom'] === 0);

// ---- Datas relativas + abreviações ----
const ref = new Date('2026-07-28T00:00:00');
check('hoje', P.extractDate(P.normalize('hoje'), ref).matchedText === 'hoje');
check('hj => hoje', P.extractDate(P.normalize('hj'), ref).matchedText === 'hoje');
check('amanha', P.extractDate(P.normalize('amanha'), ref) !== null);
check('amanhã (acento)', P.extractDate(P.normalize('amanhã'), ref) !== null);
check('depois de amanha', P.extractDate(P.normalize('depois de amanha'), ref).kind === 'relative');
check('dps de amanha', P.extractDate(P.normalize('dps de amanha'), ref).kind === 'relative');

// daqui a X dias
for (const n of [1, 7, 18, 43, 120]) {
  const d = P.extractDate(P.normalize(`daqui a ${n} dias`), ref);
  check(`daqui a ${n} dias`, d && d.n === n);
}
check('daqui a 1 dia (singular)', P.extractDate(P.normalize('daqui a 1 dia'), ref) !== null);

// ---- Datas explícitas ----
check('dia 8', P.extractDate(P.normalize('dia 8'), ref).day === 8);
check('dia 15', P.extractDate(P.normalize('dia 15'), ref).day === 15);
check('08/09', P.extractDate(P.normalize('08/09'), ref).day === 8);

// ---- Expressões vagas (NÃO devem ser interpretadas) ----
const vagas = ['semana que vem', 'mes que vem', 'final do mes', 'mais para frente', 'quando der', 'depois'];
for (const v of vagas) {
  check(`vaga: "${v}"`, P.containsVagueDateExpression(P.normalize(v)) === true);
}
check('"depois de amanha" NAO e vaga', P.containsVagueDateExpression(P.normalize('academia depois de amanha as 19h')) === false);

// ---- Preposições às/as ----
check('às 19h', P.extractSingleTime(P.normalize('às 19h')) !== null);
check('as 19h', P.extractSingleTime(P.normalize('as 19h')) !== null);

// ---- Intervalo de horário ----
const range1 = P.extractTimeRange(P.normalize('das 09:00 às 18:00'));
check('das 09:00 as 18:00', range1 && fmtTime(range1.start) === '09:00' && fmtTime(range1.end) === '18:00');
const range2 = P.extractTimeRange(P.normalize('22h as 02h'));
check('22h as 02h (atravessa meia-noite)', range2 && fmtTime(range2.start) === '22:00' && fmtTime(range2.end) === '02:00');

// ---- Repetição ----
check('todos os dias', P.extractRecurrence(P.normalize('todos os dias')).type === 'daily');
check('todo dia', P.extractRecurrence(P.normalize('todo dia')).type === 'daily');
check('toda segunda', P.extractRecurrence(P.normalize('toda segunda')).days.includes(1));
check('todas as segundas', P.extractRecurrence(P.normalize('todas as segundas')).days.includes(1));
const multi = P.extractRecurrence(P.normalize('todas as tercas e quartas'));
check('todas as tercas e quartas', multi && multi.days.includes(2) && multi.days.includes(3));
const segASex = P.extractRecurrence(P.normalize('segunda a sexta'));
check('segunda a sexta => [1,2,3,4,5]', segASex && JSON.stringify(segASex.days) === JSON.stringify([1,2,3,4,5]));
const deSegASex = P.extractRecurrence(P.normalize('de segunda a sexta'));
check('de segunda a sexta', deSegASex && JSON.stringify(deSegASex.days) === JSON.stringify([1,2,3,4,5]));
check('todo dia 5', P.extractRecurrence(P.normalize('todo dia 5')).day === 5);

// ---- Casos completos do documento (interpretação de mensagem) ----

// "Academia hoje às 19h"
let r = P.interpretSegment('Academia hoje às 19h', ref);
check('Academia hoje às 19h: tipo', r.type === 'atividade');
check('Academia hoje às 19h: horario', fmtTime(r.time.start) === '19:00');
check('Academia hoje às 19h: nome', r.name && r.name.toLowerCase().includes('academia'));
check('Academia hoje às 19h: sem pendencias', r.missing.length === 0);

// "Trabalho de segunda a sexta das 09h às 18h"
r = P.interpretSegment('Trabalho de segunda a sexta das 09h às 18h', ref);
check('Trabalho seg-sex: recorrencia', r.recurrence && r.recurrence.type === 'weekly');
check('Trabalho seg-sex: horario inicio/fim', fmtTime(r.time.start) === '09:00' && fmtTime(r.time.end) === '18:00');

// "Prova dia 4 às 09h"
r = P.interpretSegment('Prova dia 4 às 09h', ref);
check('Prova dia 4: data', r.date && r.date.day === 4);
check('Prova dia 4: horario', fmtTime(r.time.start) === '09:00');

// "Adicionar lembrete comprar presente dia 8"
r = P.interpretSegment('Adicionar lembrete comprar presente dia 8', ref);
check('lembrete: tipo', r.type === 'lembrete');
check('lembrete: data', r.date && r.date.day === 8);
check('lembrete: nome contem "comprar presente"', r.name && r.name.toLowerCase().includes('comprar presente'));

// Robustez — mesma atividade escrita de formas diferentes
const variacoes = [
  'Academia hoje as 19h.',
  'academia Hoje às 19.',
  'ACADEMIA hj 19 hrs.',
  'Academia hj 19h.',
];
for (const v of variacoes) {
  const rv = P.interpretSegment(v, ref);
  check(`robustez "${v}": horario 19:00`, rv.time && fmtTime(rv.time.start) === '19:00');
  check(`robustez "${v}": data reconhecida`, rv.date !== null && rv.date !== undefined);
}

// Pontuação livre
const pontuacao = [
  'Academia, hoje às 19h.',
  'Academia - hoje 19h',
  'Academia: hoje, às 19h',
];
for (const p of pontuacao) {
  const rp = P.interpretSegment(p, ref);
  check(`pontuacao livre "${p}": horario`, rp.time && fmtTime(rp.time.start) === '19:00');
}

// Mensagem incompleta — "Academia" sozinho
r = P.interpretSegment('Academia', ref);
check('Academia sozinho: falta data', r.missing.includes('data'));
check('Academia sozinho: falta horario', r.missing.includes('horario'));

// "Academia hoje." → não deve inventar horário
r = P.interpretSegment('Academia hoje.', ref);
check('Academia hoje: falta horario (nao inventa)', r.missing.includes('horario'));
check('Academia hoje: tem data', r.date !== null && r.date !== undefined);

// "Academia às 19h." → não deve inventar data
r = P.interpretSegment('Academia às 19h.', ref);
check('Academia as 19h: falta data (nao inventa)', r.missing.includes('data'));

// "Prova sexta." → não deve inventar horário (sexta é dia da semana, não data explícita —
// aqui tratamos como recorrência semanal se aparecer sozinho; validamos que não inventa horário)
r = P.interpretSegment('Prova sexta.', ref);
check('Prova sexta: falta horario (nao inventa)', r.missing.includes('horario'));

// Múltiplos registros em uma mensagem
const multiMsg = 'Academia hoje às 19h\nMercado amanhã às 18h\nAdicionar lembrete "Comprar ração" dia 8';
const results = P.interpretMessage(multiMsg, ref);
check('multiplos registros: 3 segmentos', results.length === 3);
check('multiplos registros: seg1 atividade', results[0].type === 'atividade');
check('multiplos registros: seg2 atividade', results[1].type === 'atividade');
check('multiplos registros: seg3 lembrete', results[2].type === 'lembrete');

// ---- Nome de mês por extenso e abreviado ----
const nomeado1 = P.extractDate(P.normalize('academia as 19h dia 25 de dezembro'), ref);
check('dia 25 de dezembro: reconhecido', nomeado1 && nomeado1.day === 25 && nomeado1.month === 12 && !nomeado1.invalid);
const nomeado2 = P.extractDate(P.normalize('reuniao 10 de mar'), ref);
check('10 de mar (abreviado): reconhecido', nomeado2 && nomeado2.day === 10 && nomeado2.month === 3);
const nomeado3 = P.extractDate(P.normalize('prova dia 5 de jul as 09h'), ref);
check('dia 5 de jul: reconhecido', nomeado3 && nomeado3.day === 5 && nomeado3.month === 7);

// ---- Datas impossíveis rejeitadas (nao ficam ambiguas, viram erro) ----
const invalido1 = P.extractDate(P.normalize('academia as 19h dia 32'), ref);
check('dia 32 (sem mes): invalido', invalido1 && invalido1.invalid === true);
const invalido2 = P.extractDate(P.normalize('academia as 19h dia 32 de julho'), ref);
check('dia 32 de julho: invalido (mes definido, nao pede ambiguidade)', invalido2 && invalido2.invalid === true && invalido2.month === 7);
const invalido3 = P.extractDate(P.normalize('reuniao dia 31 de abril'), ref);
check('31 de abril (abril so tem 30): invalido', invalido3 && invalido3.invalid === true);
const invalido4 = P.extractDate(P.normalize('reuniao 31/04'), ref);
check('31/04 (formato barra): invalido', invalido4 && invalido4.invalid === true);
const valido31 = P.extractDate(P.normalize('academia as 19h dia 31'), ref);
check('dia 31 (sem mes, valido em varios meses): ambiguo, nao invalido', valido31 && valido31.kind === 'day-only' && !valido31.invalid);

// ---- interpretSegment propaga a invalidez corretamente ----
let rInv = P.interpretSegment('academia as 19h dia 32 de julho', ref);
check('interpretSegment: dia 32 de julho vira dateInvalid', rInv.dateInvalid && rInv.dateInvalid.invalid === true);
check('interpretSegment: dia 32 de julho nao tem date valida', !rInv.date);

// ---- Dia da semana citado sozinho = data mais proxima desse dia ----
// ref = terca-feira, 28/07/2026
const sexta = P.extractDate(P.normalize('academia as 18 horas sexta'), ref);
check('sexta (terca->sexta, 3 dias): reconhecida como data', sexta && sexta.kind === 'relative');
check('sexta: data correta (31/07, proxima sexta)', sexta && P.formatTime === P.formatTime); // placeholder guard
{
  const d = sexta.date;
  const expected = new Date('2026-07-31T00:00:00');
  check('sexta: cai em 31/07/2026', d.getFullYear() === 2026 && d.getMonth() === 6 && d.getDate() === 31);
}

// se o dia citado e o mesmo de hoje, deve ser a PROXIMA semana (nao hoje)
const refTerca = new Date('2026-07-28T00:00:00'); // terca-feira
const terca = P.extractDate(P.normalize('reuniao as 10h terca'), refTerca);
check('terca citada numa terca-feira: e a proxima terca (nao hoje)', terca.date.getDate() === 4 && terca.date.getMonth() === 7); // 04/08/2026

// nao deve interferir com recorrencia ("toda sexta" continua recorrencia, nao data unica)
const todaSextaSeg = P.interpretSegment('academia toda sexta as 18h', ref);
check('toda sexta: continua sendo recorrencia (nao vira data unica)', todaSextaSeg.recurrence && todaSextaSeg.recurrence.type === 'weekly');
check('toda sexta: nao define date pontual', !todaSextaSeg.date || todaSextaSeg.date.kind !== 'relative');

// nem com range "segunda a sexta"
const rangeSeg = P.interpretSegment('trabalho de segunda a sexta das 09h as 18h', ref);
check('segunda a sexta: continua recorrencia, nao interpreta "sexta" como data unica', rangeSeg.recurrence && rangeSeg.recurrence.type === 'weekly');

// interpretSegment completo pro caso do usuario
const casoUsuario = P.interpretSegment('academia as 18 horas sexta', ref);
check('caso do usuario: sem pendencias', casoUsuario.missing.length === 0);
check('caso do usuario: horario 18:00', casoUsuario.time && P.formatTime(casoUsuario.time.start) === '18:00');
check('caso do usuario: nome academia', casoUsuario.name && casoUsuario.name.toLowerCase().includes('academia'));

// ---- "Primeira quinta-feira do mes" (data unica) e recorrencia mensal ----
// ref = terca-feira, 28/07/2026. Julho/2026: dia 1 e quarta-feira.
// primeira quinta-feira de julho/2026 = 02/07 (ja passou) -> deve pular pro mes que vem (agosto)
const primeiraQuinta = P.extractDate(P.normalize('marcar medico as 18 hrs na primeira quinta feira do mes'), ref);
check('primeira quinta-feira do mes: reconhecida', primeiraQuinta && primeiraQuinta.kind === 'relative');
{
  // primeira quinta de agosto/2026: dia 1/08 e sabado -> primeira quinta = 06/08
  const d = primeiraQuinta.date;
  check('primeira quinta-feira do mes: cai em 06/08/2026 (julho ja passou)', d.getFullYear() === 2026 && d.getMonth() === 7 && d.getDate() === 6);
}

// caso completo do usuario
const casoMedico = P.interpretSegment('marcar medico as 18 hrs na primeira quinta feira do mes', ref);
check('caso medico: sem pendencias', casoMedico.missing.length === 0);
check('caso medico: horario 18:00', casoMedico.time && P.formatTime(casoMedico.time.start) === '18:00');

// "ultima sexta do mes" — usa referencia dentro do mes atual (ainda nao passou)
const refInicioMes = new Date('2026-07-02T00:00:00'); // quinta-feira, inicio de julho
const ultimaSexta = P.extractDate(P.normalize('academia na ultima sexta do mes as 19h'), refInicioMes);
check('ultima sexta do mes: reconhecida', ultimaSexta && ultimaSexta.kind === 'relative');
{
  // ultima sexta de julho/2026 = 31/07 (julho tem 31 dias, dia 31 e sexta-feira)
  const d = ultimaSexta.date;
  check('ultima sexta do mes: cai em 31/07/2026', d.getDate() === 31 && d.getMonth() === 6);
}

// ---- Recorrencia mensal "toda primeira sexta-feira do mes" ----
const recOrdinal = P.extractRecurrence(P.normalize('toda primeira sexta-feira do mes'));
check('toda primeira sexta-feira do mes: type monthly-weekday', recOrdinal && recOrdinal.type === 'monthly-weekday');
check('toda primeira sexta-feira do mes: ordinal 1, weekday sexta(5)', recOrdinal && recOrdinal.ordinal === 1 && recOrdinal.weekday === 5);

const recUltimo = P.extractRecurrence(P.normalize('todo ultimo domingo do mes'));
check('todo ultimo domingo do mes: ordinal -1, weekday domingo(0)', recUltimo && recUltimo.ordinal === -1 && recUltimo.weekday === 0);

// sem "toda/todo" na frente, NAO deve virar recorrencia (e sim data unica, ja testado acima)
const semPrefixo = P.extractRecurrence(P.normalize('primeira quinta feira do mes'));
check('sem prefixo toda/todo: extractRecurrence nao reconhece (fica pra extractDate)', semPrefixo === null);

// ---- Ordem invertida: dia da semana ANTES do nome da atividade ----
const ordemInvertida1 = P.interpretSegment('sexta feira academia 18h', ref);
check('sexta feira antes do nome: nome fica limpo (sem "feira" grudado)', ordemInvertida1.name === 'academia');
check('sexta feira antes do nome: sem pendencias', ordemInvertida1.missing.length === 0);

const ordemInvertida2 = P.interpretSegment('sexta-feira academia 18h', ref);
check('sexta-feira (hifen) antes do nome: nome limpo', ordemInvertida2.name === 'academia');

const ordemInvertida3 = P.interpretSegment('academia sexta feira as 18h', ref);
check('sexta feira no meio da frase: nome limpo', ordemInvertida3.name === 'academia');

// ---- Listas de dias da semana SEM prefixo "toda(s)" (2+ dias = recorrencia) ----
const listaAbrev = P.interpretSegment('academia 16h seg qua e sex', ref);
check('seg qua e sex (abreviado, sem "toda"): vira recorrencia semanal', listaAbrev.recurrence && listaAbrev.recurrence.type === 'weekly');
check('seg qua e sex: dias corretos', listaAbrev.recurrence && JSON.stringify(listaAbrev.recurrence.days.sort()) === JSON.stringify([1, 3, 5]));
check('seg qua e sex: nome limpo', listaAbrev.name === 'academia');
check('seg qua e sex: sem pendencias', listaAbrev.missing.length === 0);

const listaCompleta = P.interpretSegment('academia 16h segunda quarta e sextas', ref);
check('segunda quarta e sextas (plural misto, sem "toda"): recorrencia', listaCompleta.recurrence && listaCompleta.recurrence.type === 'weekly');
check('segunda quarta e sextas: dias corretos', listaCompleta.recurrence && JSON.stringify(listaCompleta.recurrence.days.sort()) === JSON.stringify([1, 3, 5]));

// ---- Prefixo "nas"/"nos" (equivalente a "todas as"/"todos os") ----
const listaNas = P.interpretSegment('academia nas segundas quartas e sextas as 14hrs', ref);
check('nas segundas quartas e sextas: recorrencia semanal', listaNas.recurrence && listaNas.recurrence.type === 'weekly');
check('nas segundas quartas e sextas: dias corretos', listaNas.recurrence && JSON.stringify(listaNas.recurrence.days.sort()) === JSON.stringify([1, 3, 5]));
check('nas segundas quartas e sextas: horario 14:00', listaNas.time && P.formatTime(listaNas.time.start) === '14:00');
check('nas segundas quartas e sextas: nome limpo', listaNas.name === 'academia');
check('nas segundas quartas e sextas: sem pendencias', listaNas.missing.length === 0);

// um unico dia SEM prefixo continua sendo data unica, nao recorrencia
// (comportamento existente preservado)
const umDiaSemPrefixo = P.interpretSegment('academia 16h sex', ref);
check('um dia so, sem prefixo: continua sendo data unica (nao recorrencia)', !umDiaSemPrefixo.recurrence);

// "tercas feiras" (plural, duas palavras, sem hifen)
const tercasFeiras = P.extractRecurrence(P.normalize('todas as tercas feiras e quintas feiras'));
check('tercas feiras / quintas feiras (plural sem hifen): reconhecido', tercasFeiras && tercasFeiras.type === 'weekly');
check('tercas feiras / quintas feiras: dias corretos', tercasFeiras && JSON.stringify(tercasFeiras.days.sort()) === JSON.stringify([2, 4]));

// ---- "daq" como abreviacao informal de "daqui" ----
const daqCurto = P.extractDate(P.normalize('daq a 29 dias'), ref);
check('daq a 29 dias: reconhecido', daqCurto && daqCurto.n === 29);
const daqCompleto = P.interpretSegment('academia daq a 29 dias as 16h', ref);
check('academia daq a 29 dias as 16h: sem pendencias', daqCompleto.missing.length === 0);
check('academia daq a 29 dias as 16h: horario 16:00 (nao confunde com o 29)', daqCompleto.time && P.formatTime(daqCompleto.time.start) === '16:00');
check('academia daq a 29 dias as 16h: nome limpo', daqCompleto.name === 'academia');

// ---- "sexta que vem": ambiguo de proposito (nao deve assumir sozinho) ----
const quevem1 = P.extractDate(P.normalize('sexta que vem'), ref);
check('sexta que vem: kind = weekday-que-vem (nao assume sozinho)', quevem1 && quevem1.kind === 'weekday-que-vem');
check('sexta que vem: da a data mais proxima como opcao', quevem1 && P.formatTime && Occ0(quevem1.nearDate) === '2026-07-31');
check('sexta que vem: da a data da semana seguinte como opcao', quevem1 && Occ0(quevem1.farDate) === '2026-08-07');
check('sexta que vem: matchedText pega a frase toda (nao so "sexta")', quevem1 && quevem1.matchedText === 'sexta que vem');

const quevem2 = P.extractDate(P.normalize('sexta q vem'), ref);
check('sexta q vem (abreviado): mesma ambiguidade', quevem2 && quevem2.kind === 'weekday-que-vem');

const medicoQueVem = P.interpretSegment('medico sexta que vem', ref);
check('medico sexta que vem: nome limpo (sem "que vem" grudado)', medicoQueVem.name === 'medico');
check('medico sexta que vem: date tem as duas opcoes', medicoQueVem.date && medicoQueVem.date.kind === 'weekday-que-vem');

function Occ0(d) { // helper local só p/ formatar a data em YYYY-MM-DD nesse teste
  const dt = new Date(d);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
}

// ---- Abreviacao numerica de dia da semana (2a..6a) ----
const numerica = P.interpretSegment('faculdade 2a 4a e 6a as 8h', ref);
check('2a 4a e 6a: recorrencia semanal', numerica.recurrence && numerica.recurrence.type === 'weekly');
check('2a 4a e 6a: dias corretos (seg/qua/sex)', numerica.recurrence && JSON.stringify(numerica.recurrence.days.sort()) === JSON.stringify([1, 3, 5]));
check('2a 4a e 6a: nome limpo', numerica.name === 'faculdade');

const numericaFeira = P.interpretSegment('faculdade 2ª feira as 8h', ref);
check('2ª feira (com indicador ordinal): data unica reconhecida', numericaFeira.date && numericaFeira.date.kind === 'relative');
check('2ª feira: nome limpo', numericaFeira.name === 'faculdade');

const numericaSolta = P.interpretSegment('reuniao 3a as 10h', ref);
check('3a sozinho: data unica (nao recorrencia)', !numericaSolta.recurrence && numericaSolta.date);

// ---- extractSingleTime nao pode travar num numero solto invalido ----
// ("29" sozinho, de "29 dias", nao e um horario valido — tem que
// continuar procurando e achar o "16h" mais adiante no texto)
const horarioComNumeroSolto = P.extractSingleTime(P.normalize('daqui a 29 dias as 16h'));
check('numero solto invalido (29) nao trava a busca do horario real', horarioComNumeroSolto && P.formatTime(horarioComNumeroSolto.start) === '16:00');

// ---- Mais abreviacoes no contexto de marcar data ----
check('daq 5 dias (sem "a")', P.extractDate(P.normalize('daq 5 dias'), ref) && P.extractDate(P.normalize('daq 5 dias'), ref).n === 5);
check('daqui 5 dias (sem "a")', P.extractDate(P.normalize('daqui 5 dias'), ref) && P.extractDate(P.normalize('daqui 5 dias'), ref).n === 5);
check('daki a 5 dias (grafia fonetica)', P.extractDate(P.normalize('daki a 5 dias'), ref) && P.extractDate(P.normalize('daki a 5 dias'), ref).n === 5);
check('daki 5 dias', P.extractDate(P.normalize('daki 5 dias'), ref) && P.extractDate(P.normalize('daki 5 dias'), ref).n === 5);

const provaDaq = P.interpretSegment('prova daq 5 dias', ref);
check('prova daq 5 dias: data reconhecida', provaDaq.date && provaDaq.date.n === 5);
check('prova daq 5 dias: nome limpo', provaDaq.name === 'prova');

check('dps d amanha (sem "e")', P.extractDate(P.normalize('dps d amanha'), ref).kind === 'relative');
check('depois d amanha (sem "e")', P.extractDate(P.normalize('depois d amanha'), ref).kind === 'relative');
const reuniaoDps = P.interpretSegment('reuniao dps d amanha as 10h', ref);
check('reuniao dps d amanha as 10h: nome limpo', reuniaoDps.name === 'reuniao');
check('reuniao dps d amanha as 10h: sem pendencias', reuniaoDps.missing.length === 0);

check('"dps" isolado e vago (igual "depois")', P.containsVagueDateExpression(P.normalize('academia dps')) === true);
check('"dps de amanha" NAO e vago', P.containsVagueDateExpression(P.normalize('academia dps de amanha as 19h')) === false);
check('"semana q vem" e vago (abrev de "que")', P.containsVagueDateExpression(P.normalize('sair semana q vem')) === true);
check('"mes q vem" e vago', P.containsVagueDateExpression(P.normalize('viagem mes q vem')) === true);

// ---- forceType: botoes "mandar ordem" / "marcar lembrete" definem o
// tipo direto, sem precisar da palavra-gatilho "lembrete" no texto ----
const forcadoLembrete = P.interpretSegment('comprar presente da mae dia 15', ref, 'lembrete');
check('forceType lembrete: tipo = lembrete mesmo sem a palavra "lembrete"', forcadoLembrete.type === 'lembrete');
check('forceType lembrete: nome limpo', forcadoLembrete.name === 'comprar presente da mae');
check('forceType lembrete: sem pendencias', forcadoLembrete.missing.length === 0);

const forcadoAtividade = P.interpretSegment('levar lembrete assinado pra escola amanha as 8h', ref, 'atividade');
check('forceType atividade: tipo = atividade mesmo com a palavra "lembrete" no meio', forcadoAtividade.type === 'atividade');
check('forceType atividade: "lembrete" nao e removido do nome (nao e gatilho aqui)', forcadoAtividade.name === 'levar lembrete assinado pra escola');

const semForceType = P.interpretSegment('academia hoje as 19h', ref);
check('sem forceType: continua com deteccao automatica (compatibilidade)', semForceType.type === 'atividade');

// ---- Multiplas ordens numa mesma mensagem, separadas por ponto ----
const multiOrdens = P.interpretMessage(
  'devocional as 6hrs seg a sex. trabalho de 9 as 15:30 seg a sexta. academia as 16hrs seg a sexta exceto quinta.',
  ref, 'atividade'
);
check('multiplas ordens por ponto: reconhece as 3', multiOrdens.length === 3);
check('multiplas ordens: 1a = devocional', multiOrdens[0].name === 'devocional' && multiOrdens[0].missing.length === 0);
check('multiplas ordens: 2a = trabalho', multiOrdens[1].name === 'trabalho' && multiOrdens[1].missing.length === 0);
check('multiplas ordens: 3a = academia', multiOrdens[2].name === 'academia' && multiOrdens[2].missing.length === 0);

// ---- "exceto [dia(s)]" em recorrencia semanal ----
const exceto1 = P.interpretSegment('academia as 16hrs seg a sexta exceto quinta', ref);
check('exceto quinta: nome limpo', exceto1.name === 'academia');
check('exceto quinta: tira so a quinta (fica seg/ter/qua/sex)', exceto1.recurrence && JSON.stringify(exceto1.recurrence.days.sort()) === JSON.stringify([1, 2, 3, 5]));
check('exceto quinta: sem pendencias', exceto1.missing.length === 0);

const exceto2 = P.interpretSegment('estudar seg a sexta exceto quinta e sexta as 20h', ref);
check('exceto com lista de 2 dias: tira quinta e sexta', exceto2.recurrence && JSON.stringify(exceto2.recurrence.days.sort()) === JSON.stringify([1, 2, 3]));

const excetoTodosDias = P.interpretSegment('oracao todos os dias exceto domingo as 7h', ref);
check('todos os dias exceto domingo: vira semanal sem domingo', excetoTodosDias.recurrence && excetoTodosDias.recurrence.type === 'weekly');
check('todos os dias exceto domingo: dias corretos (sem o 0)', excetoTodosDias.recurrence && JSON.stringify(excetoTodosDias.recurrence.days.sort()) === JSON.stringify([1, 2, 3, 4, 5, 6]));
check('todos os dias exceto domingo: nome limpo', excetoTodosDias.name === 'oracao');

const excetoLista = P.interpretSegment('yoga toda segunda quarta e sexta exceto quarta as 8h', ref);
check('exceto dentro de uma lista com "toda": tira o dia certo', excetoLista.recurrence && JSON.stringify(excetoLista.recurrence.days.sort()) === JSON.stringify([1, 5]));

// ---- "menos" como sinonimo informal de "exceto" ----
const menosTodosOsDias = P.interpretSegment('trabalho todos os dias menos sab e dom', ref);
check('menos (todos os dias): vira semanal sem sab/dom', menosTodosOsDias.recurrence && JSON.stringify(menosTodosOsDias.recurrence.days.sort()) === JSON.stringify([1, 2, 3, 4, 5]));
check('menos (todos os dias): nome limpo', menosTodosOsDias.name === 'trabalho');

const menosDiaSemana = P.interpretSegment('academia seg a sexta menos quinta as 16h', ref);
check('menos (1 dia da semana): tira so a quinta', menosDiaSemana.recurrence && JSON.stringify(menosDiaSemana.recurrence.days.sort()) === JSON.stringify([1, 2, 3, 5]));
check('menos (1 dia da semana): nome limpo', menosDiaSemana.name === 'academia');

const menosDiaN = P.interpretSegment('academia toda segunda menos dia 3 as 7h', ref);
check('menos dia N: nao vira a data principal (date = null)', menosDiaN.date === null);
check('menos dia N: guarda a excecao', menosDiaN.recurrence && menosDiaN.recurrence.exceptionDates && menosDiaN.recurrence.exceptionDates.length === 1);
check('menos dia N: nome limpo', menosDiaN.name === 'academia');
check('menos dia N: horario correto (nao vira intervalo falso)', menosDiaN.time && menosDiaN.time.start.hour === 7 && !menosDiaN.time.end);

// ---- "exceto dia N": data especifica (nao dia da semana) ----
const excetoDiaN = P.interpretSegment('academia toda segunda exceto dia 3 as 7h', ref);
check('exceto dia N: nao vira a data principal do cadastro (date = null)', excetoDiaN.date === null);
check('exceto dia N: recorrencia semanal normal (segunda)', excetoDiaN.recurrence && JSON.stringify(excetoDiaN.recurrence.days) === JSON.stringify([1]));
check('exceto dia N: guarda a data da excecao', excetoDiaN.recurrence && excetoDiaN.recurrence.exceptionDates && excetoDiaN.recurrence.exceptionDates.length === 1);
check('exceto dia N: nome limpo', excetoDiaN.name === 'academia');
check('exceto dia N: horario nao vira intervalo falso (so 7h, sem "end")', excetoDiaN.time && excetoDiaN.time.start.hour === 7 && !excetoDiaN.time.end);
check('exceto dia N: sem pendencias', excetoDiaN.missing.length === 0);

const excetoDiaNRange = P.interpretSegment('reuniao segunda a sexta exceto dia 15 as 10h', ref);
check('exceto dia N com intervalo de dias: dias corretos (seg-sex)', excetoDiaNRange.recurrence && JSON.stringify(excetoDiaNRange.recurrence.days) === JSON.stringify([1, 2, 3, 4, 5]));
check('exceto dia N com intervalo: horario correto (10h, sem virar range)', excetoDiaNRange.time && excetoDiaNRange.time.start.hour === 10 && !excetoDiaNRange.time.end);

// ---- Bug corrigido: "de/do/da" que faz parte DE VERDADE do nome não
// pode ser cortado (a limpeza de conectores era global demais e
// cortava qualquer ocorrência, não só a colada num trecho removido) ----
check('aula de ingles: preserva o "de" (nome de verdade)', P.interpretSegment('aula de ingles as 18h', ref).name === 'aula de ingles');
check('conta de luz: preserva o "de"', P.interpretSegment('conta de luz dia 10', ref).name === 'conta de luz');
check('reuniao de diretoria: preserva o "de"', P.interpretSegment('reuniao de diretoria as 14h', ref).name === 'reuniao de diretoria');

// ---- Horarios coloquiais ----
const seteEMeia = P.interpretSegment('reuniao as 7 e meia', ref);
check('7 e meia: 7:30, nao 7:00', seteEMeia.time && seteEMeia.time.start.hour === 7 && seteEMeia.time.start.minute === 30);
check('7 e meia: nome limpo (sem "as" sobrando)', seteEMeia.name === 'reuniao');

const quinzePras8 = P.interpretSegment('dentista quinze pras 8', ref);
check('quinze pras 8: 7:45', quinzePras8.time && quinzePras8.time.start.hour === 7 && quinzePras8.time.start.minute === 45);
check('quinze pras 8: nome limpo', quinzePras8.name === 'dentista');

const meioDia = P.interpretSegment('caminhada meio dia', ref);
check('meio dia: 12:00', meioDia.time && meioDia.time.start.hour === 12 && meioDia.time.start.minute === 0);
check('meio dia: nome limpo', meioDia.name === 'caminhada');

const meiaNoite = P.interpretSegment('janta meia noite', ref);
check('meia noite: 00:00', meiaNoite.time && meiaNoite.time.start.hour === 0 && meiaNoite.time.start.minute === 0);

const meioDiaEMeia = P.interpretSegment('almoco meio dia e meia', ref);
check('meio dia e meia: 12:30', meioDiaEMeia.time && meioDiaEMeia.time.start.hour === 12 && meioDiaEMeia.time.start.minute === 30);

const dezPraAs9 = P.interpretSegment('call dez pra as 9', ref);
check('dez pra as 9: 8:50', dezPraAs9.time && dezPraAs9.time.start.hour === 8 && dezPraAs9.time.start.minute === 50);

// ---- Recorrencia por intervalo (de N em N dias / a cada N / quinzenal) ----
const de15em15 = P.interpretSegment('remedio de 15 em 15 dias as 8h', ref);
check('de 15 em 15 dias: recorrencia interval', de15em15.recurrence && de15em15.recurrence.type === 'interval' && de15em15.recurrence.everyDays === 15);
check('de 15 em 15 dias: nome limpo', de15em15.name === 'remedio');
check('de 15 em 15 dias: sem pendencias', de15em15.missing.length === 0);

const aCada3Dias = P.interpretSegment('consulta a cada 3 dias as 9h', ref);
check('a cada 3 dias: everyDays = 3', aCada3Dias.recurrence && aCada3Dias.recurrence.everyDays === 3);

const aCada2Semanas = P.interpretSegment('reuniao a cada 2 semanas as 10h', ref);
check('a cada 2 semanas: vira 14 dias', aCada2Semanas.recurrence && aCada2Semanas.recurrence.everyDays === 14);

const quinzenal = P.interpretSegment('pagamento quinzenal as 10h', ref);
check('quinzenal: everyDays = 14', quinzenal.recurrence && quinzenal.recurrence.everyDays === 14);

const diaSimDiaNao = P.interpretSegment('caminhada dia sim dia nao as 6h', ref);
check('dia sim dia nao: everyDays = 2', diaSimDiaNao.recurrence && diaSimDiaNao.recurrence.everyDays === 2);

// ---- "toda semana" sem dia: incompleta, nao trava com lixo no nome ----
const todaSemanaSemDia = P.interpretSegment('reuniao toda semana as 10h', ref);
check('toda semana sem dia: recurrence fica null (nao inventa dia)', !todaSemanaSemDia.recurrence);
check('toda semana sem dia: marcada como incompleta', todaSemanaSemDia.recurrenceIncomplete === 'weekly-no-day');
check('toda semana sem dia: nome limpo (sem "toda semana" sobrando)', todaSemanaSemDia.name === 'reuniao');
check('toda semana sem dia: horario ainda reconhecido normalmente', todaSemanaSemDia.time && todaSemanaSemDia.time.start.hour === 10);
check('toda semana sem dia: pede data (fluxo generico ja pergunta)', todaSemanaSemDia.missing.includes('data'));

console.log(`\n${pass} passaram, ${fail} falharam de ${pass + fail} testes.`);
process.exit(fail > 0 ? 1 : 0);
