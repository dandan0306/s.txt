const O = require('./occurrences.js');

let pass = 0, fail = 0;
function check(label, cond) {
  if (cond) { pass++; } else { fail++; console.log('FALHOU:', label); }
}

function t(h, m) { return { hour: h, minute: m }; }

// ---- Recorrência diária ----
const daily = {
  id: 's1', type: 'atividade', name: 'Tomar remédio',
  time: { start: t(8, 0) }, priority: null,
  startDate: '2026-07-01', endDate: null,
  recurrence: { type: 'daily' }, exceptions: {},
};
let occ = O.expandRecurrence(daily, '2026-07-01', '2026-07-05');
check('diaria: 5 ocorrencias', occ.length === 5);
check('diaria: primeira em 07-01', occ[0].occurrenceDate === '2026-07-01');
check('diaria: ultima em 07-05', occ[4].occurrenceDate === '2026-07-05');

// ---- Recorrência semanal (segunda a sexta) ----
const weekly = {
  id: 's2', type: 'atividade', name: 'Trabalho',
  time: { start: t(9, 0), end: t(18, 0) }, priority: null,
  startDate: '2026-07-01', endDate: null,
  recurrence: { type: 'weekly', days: [1, 2, 3, 4, 5] }, exceptions: {},
};
// Julho 2026: dia 1 é quarta-feira
occ = O.expandRecurrence(weekly, '2026-07-01', '2026-07-31');
const weekdays = occ.map(o => O.weekdayOf(o.occurrenceDate));
check('semanal: nenhum sabado/domingo', weekdays.every(w => w >= 1 && w <= 5));
check('semanal: tem ocorrencias', occ.length > 15);

// ---- Recorrência mensal por dia fixo ----
const monthly = {
  id: 's3', type: 'atividade', name: 'Pagar aluguel',
  time: { start: t(10, 0) }, priority: 'alta',
  startDate: '2026-01-05', endDate: null,
  recurrence: { type: 'monthly-day', day: 5 }, exceptions: {},
};
occ = O.expandRecurrence(monthly, '2026-06-01', '2026-09-30');
check('mensal: 4 ocorrencias (jun,jul,ago,set)', occ.length === 4);
check('mensal: todas no dia 5', occ.every(o => o.occurrenceDate.endsWith('-05')));

// ---- Exceção: exclusão de uma ocorrência avulsa ----
const dailyComExcecao = O.deleteSingleOccurrence(daily, '2026-07-03');
occ = O.expandRecurrence(dailyComExcecao, '2026-07-01', '2026-07-05');
check('exclusao avulsa: 4 ocorrencias (uma removida)', occ.length === 4);
check('exclusao avulsa: 07-03 nao aparece', !occ.some(o => o.occurrenceDate === '2026-07-03'));

// ---- Exceção: editar só uma ocorrência ----
const dailyComEdicao = O.editSingleOccurrence(daily, '2026-07-02', { time: { start: t(9, 30) } });
occ = O.expandRecurrence(dailyComEdicao, '2026-07-01', '2026-07-05');
const editada = occ.find(o => o.occurrenceDate === '2026-07-02');
const naoEditada = occ.find(o => o.occurrenceDate === '2026-07-01');
check('edicao avulsa: ocorrencia editada tem novo horario', editada.time.start.hour === 9 && editada.time.start.minute === 30);
check('edicao avulsa: demais ocorrencias mantem horario original', naoEditada.time.start.hour === 8);

// ---- Split de série: "esta e as próximas" ----
const split = O.splitSeriesFromDate(daily, '2026-07-03', { time: { start: t(7, 0) } }, 's1-b');
check('split: serie original termina antes do split', split.originalSeries.endDate === '2026-07-02');
check('split: nova serie comeca no dia do split', split.newSeries.startDate === '2026-07-03');
check('split: nova serie tem novo horario', split.newSeries.time.start.hour === 7);

const occOriginal = O.expandRecurrence(split.originalSeries, '2026-07-01', '2026-07-05');
const occNova = O.expandRecurrence(split.newSeries, '2026-07-01', '2026-07-05');
check('split: serie original so tem 07-01 e 07-02', occOriginal.length === 2);
check('split: nova serie tem 07-03,04,05 com horario novo', occNova.length === 3 && occNova.every(o => o.time.start.hour === 7));

// ---- Mistura de séries + avulsas via getOccurrencesInRange ----
const avulsa = {
  id: 'a1', type: 'atividade', name: 'Dentista',
  date: '2026-07-03', time: { start: t(14, 0) }, priority: 'media',
};
const lembrete = {
  id: 'l1', type: 'lembrete', name: 'Comprar presente',
  date: '2026-07-08', priority: null,
};
const allRecords = [daily, avulsa, lembrete];
occ = O.getOccurrencesInRange(allRecords, '2026-07-01', '2026-07-08');
check('mix: inclui recorrente + avulsa + lembrete', occ.some(o => o.name === 'Tomar remédio') && occ.some(o => o.name === 'Dentista') && occ.some(o => o.name === 'Comprar presente'));
check('mix: ordenado por data e horario', occ[0].occurrenceDate <= occ[occ.length - 1].occurrenceDate);

// ---- Conflitos de horário ----
const existentesNoDia = O.getOccurrencesInRange([weekly], '2026-07-06', '2026-07-06'); // segunda, trabalho 09-18
let conflitos = O.findConflicts({ occurrenceDate: '2026-07-06', time: { start: t(10, 0), end: t(11, 0) } }, existentesNoDia);
check('conflito: horario dentro do expediente gera conflito', conflitos.length === 1);

conflitos = O.findConflicts({ occurrenceDate: '2026-07-06', time: { start: t(19, 0), end: t(20, 0) } }, existentesNoDia);
check('sem conflito: horario apos expediente', conflitos.length === 0);

// Atividade atravessando meia-noite: plantao comeca dia 10 as 22h e
// vai ate dia 11 as 02h. Uma atividade nova NO DIA 11 as 01h-03h deve
// conflitar, porque o "rabo" do plantao (00h-02h) cai no dia 11.
const overnight = {
  id: 'o1', type: 'atividade', name: 'Plantao',
  date: '2026-07-10', time: { start: t(22, 0), end: t(2, 0) }, priority: null,
};
const existentesOvernight = O.getOccurrencesInRange([overnight], '2026-07-10', '2026-07-11');

conflitos = O.findConflicts({ occurrenceDate: '2026-07-11', time: { start: t(1, 0), end: t(3, 0) } }, existentesOvernight);
check('conflito atravessando meia-noite (dia seguinte): detectado', conflitos.length === 1);

conflitos = O.findConflicts({ occurrenceDate: '2026-07-11', time: { start: t(5, 0), end: t(6, 0) } }, existentesOvernight);
check('sem conflito atravessando meia-noite: horario livre no dia seguinte', conflitos.length === 0);

// No proprio dia 10, as 23h tambem deve conflitar (mesma data do inicio)
conflitos = O.findConflicts({ occurrenceDate: '2026-07-10', time: { start: t(23, 0), end: t(23, 30) } }, existentesOvernight);
check('conflito atravessando meia-noite (dia inicial): detectado', conflitos.length === 1);

// excludeRecordId não deve conflitar consigo mesmo (edição da própria atividade)
conflitos = O.findConflicts(
  { occurrenceDate: '2026-07-03', time: { start: t(14, 0), end: t(15, 0) }, excludeRecordId: 'a1' },
  O.getOccurrencesInRange([avulsa], '2026-07-03', '2026-07-03')
);
check('excludeRecordId: edicao da propria atividade nao conflita', conflitos.length === 0);

// Lembretes nunca geram conflito
conflitos = O.findConflicts(
  { occurrenceDate: '2026-07-08', time: { start: t(9, 0), end: t(10, 0) } },
  O.getOccurrencesInRange([lembrete], '2026-07-08', '2026-07-08')
);
check('lembrete nunca gera conflito', conflitos.length === 0);

// ---- "Encostar" exatamente: uma comeca no minuto em que a outra termina ----
const trabalhoNoDia = O.getOccurrencesInRange([weekly], '2026-07-06', '2026-07-06'); // segunda, 09h-18h
let nearby = O.findNearbyActivities({ occurrenceDate: '2026-07-06', time: { start: t(18, 0), end: t(19, 0) } }, trabalhoNoDia, 60);
check('encostar exatamente (comeca quando outra termina): sinalizado como proximo', nearby.length === 1);
let conflitosEncostar = O.findConflicts({ occurrenceDate: '2026-07-06', time: { start: t(18, 0), end: t(19, 0) } }, trabalhoNoDia);
check('encostar exatamente: NAO e conflito (nao ha sobreposicao de fato)', conflitosEncostar.length === 0);

// Fora do raio de proximidade
nearby = O.findNearbyActivities({ occurrenceDate: '2026-07-06', time: { start: t(20, 0), end: t(21, 0) } }, trabalhoNoDia, 60);
check('2h de folga: fora do raio de proximidade (60min)', nearby.length === 0);

// gap pequeno (30 min) dentro do raio
nearby = O.findNearbyActivities({ occurrenceDate: '2026-07-06', time: { start: t(18, 30), end: t(19, 30) } }, trabalhoNoDia, 60);
check('gap de 30min: dentro do raio de proximidade', nearby.length === 1);

// excludeSeriesId: editando o proprio horario de uma serie recorrente,
// nao deve acusar "proximo demais" dela mesma
nearby = O.findNearbyActivities(
  { occurrenceDate: '2026-07-06', time: { start: t(18, 0), end: t(19, 0) }, excludeSeriesId: 's2' },
  trabalhoNoDia, 60
);
check('excludeSeriesId: edicao da propria serie nao acusa proximidade consigo mesma', nearby.length === 0);

// excludeRecordId: mesma ideia, mas pra uma atividade avulsa (nao recorrente)
const dentistaNoDia = O.getOccurrencesInRange([avulsa], '2026-07-03', '2026-07-03'); // Dentista as 14h
nearby = O.findNearbyActivities(
  { occurrenceDate: '2026-07-03', time: { start: t(14, 30), end: t(15, 0) }, excludeRecordId: 'a1' },
  dentistaNoDia, 60
);
check('excludeRecordId: edicao da propria atividade avulsa nao acusa proximidade consigo mesma', nearby.length === 0);

// ---- Avisos de prioridade (Aba Hoje), janela por nivel ----
const janelas = { baixa: 7, media: 15, alta: 30 };
const comPrioridade = [
  { id: 'p1', type: 'atividade', name: 'Prova', date: '2026-07-04', time: { start: t(9, 0) }, priority: 'alta' },
  { id: 'p2', type: 'atividade', name: 'Reuniao', date: '2026-07-10', time: { start: t(10, 0) }, priority: 'media' },
  { id: 'p3', type: 'atividade', name: 'Cafe', date: '2026-07-02', time: { start: t(8, 0) }, priority: null },
];
const alerts = O.getPriorityAlerts(comPrioridade, '2026-07-01', janelas);
check('alertas: so inclui com prioridade definida', alerts.length === 2);
check('alertas: ordenado por dias restantes', alerts[0].daysRemaining <= alerts[1].daysRemaining);
check('alertas: dias restantes calculado corretamente', alerts.find(a => a.name === 'Prova').daysRemaining === 3);

// janela por nivel: baixa so avisa ate 7 dias, media ate 15, alta ate 30
const testeJanelas = [
  { id: 'j1', type: 'atividade', name: 'Baixa perto', date: '2026-07-06', time: { start: t(9, 0) }, priority: 'baixa' },   // 5 dias
  { id: 'j2', type: 'atividade', name: 'Baixa longe', date: '2026-07-20', time: { start: t(9, 0) }, priority: 'baixa' },  // 19 dias, fora da janela de 7
  { id: 'j3', type: 'atividade', name: 'Media media', date: '2026-07-12', time: { start: t(9, 0) }, priority: 'media' }, // 11 dias, dentro de 15
  { id: 'j4', type: 'atividade', name: 'Media longe', date: '2026-07-25', time: { start: t(9, 0) }, priority: 'media' }, // 24 dias, fora de 15
  { id: 'j5', type: 'atividade', name: 'Alta longe', date: '2026-07-29', time: { start: t(9, 0) }, priority: 'alta' },   // 28 dias, dentro de 30
];
const alertasJanelas = O.getPriorityAlerts(testeJanelas, '2026-07-01', janelas);
const nomes = alertasJanelas.map(a => a.name);
check('baixa perto (5d): aparece', nomes.includes('Baixa perto'));
check('baixa longe (19d > janela de 7): NAO aparece', !nomes.includes('Baixa longe'));
check('media dentro (11d < janela de 15): aparece', nomes.includes('Media media'));
check('media longe (24d > janela de 15): NAO aparece', !nomes.includes('Media longe'));
check('alta longe (28d < janela de 30): aparece', nomes.includes('Alta longe'));

console.log(`\n${pass} passaram, ${fail} falharam de ${pass + fail} testes.`);
process.exit(fail > 0 ? 1 : 0);
