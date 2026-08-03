const App = require('./app.js');
const { createMemoryStore } = require('./store-memory.js');
const Occ = require('./occurrences.js');
const P = require('./parser.js');

let pass = 0, fail = 0;
function check(label, cond) {
  if (cond) { pass++; } else { fail++; console.log('FALHOU:', label); }
}

const ref = new Date('2026-07-28T00:00:00'); // terça-feira

async function run() {
  // ---- Fluxo completo: mensagem -> rascunho completo -> salvar ----
  let store = createMemoryStore();
  let drafts = App.interpretMessage('Academia hoje às 19h', ref);
  check('fluxo: 1 rascunho', drafts.length === 1);
  check('fluxo: rascunho completo', App.draftIsComplete(drafts[0]));

  const resolvedDate = Occ.toDateStr(ref); // "hoje" resolvido
  const record = App.draftToRecord(drafts[0], 'media', resolvedDate);
  check('fluxo: registro sem recorrencia', !record.recurrence);
  check('fluxo: registro com data resolvida', record.date === resolvedDate);

  const conflicts1 = await App.checkConflicts(store, { occurrenceDate: resolvedDate, time: record.time });
  check('fluxo: sem conflitos (store vazio)', conflicts1.conflicts.length === 0 && conflicts1.nearby.length === 0);

  const saved = await App.saveRecord(store, record);
  check('fluxo: registro salvo com id', !!saved.id);

  // ---- Conflito duro: mesmo horario exato ----
  const sameTimeCandidate = { occurrenceDate: resolvedDate, time: { start: { hour: 19, minute: 0 } } };
  const conflicts2 = await App.checkConflicts(store, sameTimeCandidate);
  check('conflito: detectado no mesmo horario exato', conflicts2.conflicts.length === 1);
  check('conflito: aponta a atividade certa', conflicts2.conflicts[0].name.toLowerCase().includes('academia'));

  // ---- "Atividade muito próxima": 15 min de diferença, sem sobrepor ----
  const nearCandidate = { occurrenceDate: resolvedDate, time: { start: { hour: 19, minute: 15 } } };
  const conflicts2b = await App.checkConflicts(store, nearCandidate);
  check('proximidade: nao e conflito duro', conflicts2b.conflicts.length === 0);
  check('proximidade: mas e sinalizado como muito proximo', conflicts2b.nearby.length === 1);

  // ---- Atividade recorrente: "Trabalho de segunda a sexta das 09h às 18h" ----
  let drafts2 = App.interpretMessage('Trabalho de segunda a sexta das 09h às 18h', ref);
  const draft2 = drafts2[0];
  check('recorrente: rascunho completo', App.draftIsComplete(draft2));
  const rec2 = App.draftToRecord(draft2, null, Occ.toDateStr(ref));
  check('recorrente: registro tem recurrence', !!rec2.recurrence);
  const savedRec2 = await App.saveRecord(store, rec2);

  // Checa que uma segunda-feira dentro do período tem "Trabalho" das 9-18h
  const dayView = await App.getDay(store, '2026-08-03'); // segunda-feira
  check('recorrente: aparece numa segunda-feira futura', dayView.some(o => o.name === 'Trabalho'));

  // ---- Lembrete ----
  let drafts3 = App.interpretMessage('Adicionar lembrete comprar presente dia 8', ref);
  const draft3 = drafts3[0];
  check('lembrete: tipo correto', draft3.type === 'lembrete');
  // "dia 8" com referência 28/07/2026: 8 de julho já passou, então não
  // deve nem ser oferecido como opção — só sobra agosto, sem ambiguidade.
  const dayResolved = App.resolveDayOnly(draft3.date.day, ref);
  check('lembrete: dia 8 (ja passou em julho) resolve direto pra agosto, sem perguntar', dayResolved.ambiguous === false && dayResolved.date === '2026-08-08');

  const rec3 = App.draftToRecord(draft3, null, dayResolved.date);
  await App.saveRecord(store, rec3);

  // ---- "dia 17" com referencia 28/07: nao pode oferecer 17 de julho
  // (ja passou) como opcao — bug relatado pelo usuario ----
  const dia17 = App.resolveDayOnly(17, ref);
  check('dia 17 (ja passou em julho): nao ambiguo, resolve so pra agosto', dia17.ambiguous === false && dia17.date === '2026-08-17');
  check('dia 17: nao inclui julho (ja passou) entre as opcoes', !(dia17.options || []).includes('2026-07-17'));

  // "dia 30" com referencia 28/07: ainda nao passou este mes -> ambiguo
  // entre julho (dia 30, ainda por vir) e agosto (dia 30)
  const dia30 = App.resolveDayOnly(30, ref);
  check('dia 30 (ainda nao chegou este mes): continua ambiguo entre jul/ago', dia30.ambiguous === true && dia30.options.length === 2);

  // "dia 28" = a propria referencia (hoje): hoje continua valido como opcao
  const dia28 = App.resolveDayOnly(28, ref);
  check('dia 28 (e hoje): hoje continua sendo uma opcao valida', (dia28.options || [dia28.date]).includes('2026-07-28'));

  // ---- Edição de ocorrência única (não afeta a série) ----
  const seriesId = savedRec2.id;
  await App.editOccurrence(store, seriesId, '2026-08-03', { time: { start: { hour: 10, minute: 0 }, end: { hour: 17, minute: 0 } } }, 'single');
  const day0803 = await App.getDay(store, '2026-08-03');
  const day0804 = await App.getDay(store, '2026-08-04');
  const trabalho0803 = day0803.find(o => o.name === 'Trabalho');
  const trabalho0804 = day0804.find(o => o.name === 'Trabalho');
  check('edicao unica: dia editado tem novo horario', trabalho0803.time.start.hour === 10);
  check('edicao unica: outro dia mantem horario original', trabalho0804.time.start.hour === 9);

  // ---- Edição "esta e as próximas" (split de série) ----
  await App.editOccurrence(store, seriesId, '2026-09-01', { time: { start: { hour: 8, minute: 0 }, end: { hour: 16, minute: 0 } } }, 'future');
  const day0831 = await App.getDay(store, '2026-08-31'); // segunda, antes do split
  const day0901 = await App.getDay(store, '2026-09-01'); // terça, depois do split (assumindo dia útil)
  const t0831 = day0831.find(o => o.name === 'Trabalho');
  check('split futuro: antes do split mantem horario antigo', t0831 && t0831.time.start.hour === 9);
  // 2026-09-01 é uma terça-feira (dia útil, dentro de seg-sex)
  const t0901 = day0901.find(o => o.name === 'Trabalho');
  check('split futuro: a partir da data tem novo horario', t0901 && t0901.time.start.hour === 8);

  // ---- Exclusão de ocorrência única ----
  await App.deleteOccurrence(store, seriesId, '2026-08-05', 'single'); // uma quarta-feira
  const day0805 = await App.getDay(store, '2026-08-05');
  check('exclusao unica: nao aparece mais nesse dia', !day0805.some(o => o.name === 'Trabalho'));
  const day0806 = await App.getDay(store, '2026-08-06');
  check('exclusao unica: dia seguinte nao afetado', day0806.some(o => o.name === 'Trabalho'));

  // ---- Exclusão de registro avulso (Academia) ----
  await App.deleteRecord(store, saved.id);
  const dayHoje = await App.getDay(store, resolvedDate);
  check('exclusao avulsa: academia removida', !dayHoje.some(o => o.name.toLowerCase().includes('academia')));

  // ---- Aba Hoje ----
  const todayView = await App.getTodayView(store, '2026-08-03');
  check('aba hoje: atividades do dia presentes', todayView.atividades.some(o => o.name === 'Trabalho'));

  // ---- Aba Prioridades ----
  let storeP = createMemoryStore();
  await App.saveRecord(storeP, { type: 'atividade', name: 'Prova', date: '2026-08-10', time: { start: { hour: 9, minute: 0 } }, priority: 'alta' });
  await App.saveRecord(storeP, { type: 'atividade', name: 'Sem prioridade', date: '2026-08-11', time: { start: { hour: 9, minute: 0 } }, priority: null });
  const prioView = await App.getPriorityView(storeP, '2026-08-01', '2026-08-31');
  check('aba prioridades: so mostra com prioridade', prioView.length === 1 && prioView[0].name === 'Prova');

  // Aba Prioridades mostra só de hoje em diante (decisão do usuário) —
  // um item de prioridade de antes do rangeStart (equivalente a "hoje")
  // não deve aparecer.
  await App.saveRecord(storeP, { type: 'atividade', name: 'Prova antiga (mes passado)', date: '2026-07-15', time: { start: { hour: 9, minute: 0 } }, priority: 'alta' });
  const prioViewSoFuturo = await App.getPriorityView(storeP, '2026-08-01', '2026-08-31'); // rangeStart = "hoje" nesse cenario
  check('aba prioridades: item de antes do rangeStart (passado) nao aparece', !prioViewSoFuturo.some(o => o.name.includes('antiga')));

  // ---- Busca ----
  let storeB = createMemoryStore();
  await App.saveRecord(storeB, { type: 'atividade', name: 'Reunião com cliente', date: '2026-08-05', time: { start: { hour: 9, minute: 0 } }, priority: null });
  await App.saveRecord(storeB, { type: 'lembrete', name: 'Comprar ração do gato', date: '2026-08-06', priority: null });
  const busca1 = await App.search(storeB, 'reuni', '2026-08-01', '2026-08-31');
  check('busca: encontra por trecho parcial', busca1.length === 1 && busca1[0].name.includes('Reunião'));
  const busca2 = await App.search(storeB, 'racao', '2026-08-01', '2026-08-31'); // sem acento
  check('busca: ignora acentuacao', busca2.length === 1);

  // ---- Data explícita DD/MM ----
  const explicita = App.resolveExplicitDate(25, 12, ref); // Natal, ainda no mesmo ano
  check('data explicita: 25/12 no mesmo ano', explicita === '2026-12-25');

  // ---- Recorrencia sem data inicial explicita ("academia todos os dias") ----
  let draftsRec = App.interpretMessage('academia todos os dias', ref);
  const draftRec = draftsRec[0];
  check('recorrencia sem data: recurrence reconhecida', !!draftRec.recurrence && draftRec.recurrence.type === 'daily');
  check('recorrencia sem data: nao pede horario nem data como faltando (recorrencia nao exige)', !draftRec.missing.includes('data'));
  // O fix real fica em ui-principal.js (default = hoje quando recorrente sem data);
  // aqui confirmamos que, uma vez resolvida a data default, o registro
  // aparece corretamente em varios dias futuros.
  const recSemData = App.draftToRecord(draftRec, null, Occ.toDateStr(ref));
  let storeRec = createMemoryStore();
  await App.saveRecord(storeRec, recSemData);
  const diaSeguinte = Occ.addDaysStr(Occ.toDateStr(ref), 3);
  const viewDiaSeguinte = await App.getDay(storeRec, diaSeguinte);
  check('recorrencia sem data: aparece em dias futuros apos resolver default=hoje', viewDiaSeguinte.some(o => o.name.toLowerCase().includes('academia')));

  // ---- Janela de avisos ampliada pra 30 dias ----
  let storeJanela = createMemoryStore();
  await App.saveRecord(storeJanela, { type: 'atividade', name: 'Viagem', date: '2026-08-15', time: { start: { hour: 9, minute: 0 } }, priority: 'alta' }); // ~18 dias a partir de 28/07
  const avisosJanela = (await App.getTodayView(storeJanela, '2026-07-28')).avisos;
  check('aviso a 18 dias: aparece com janela de 30 dias', avisosJanela.some(a => a.name === 'Viagem'));

  // ---- Bolinhas de prioridade por dia (cor + quantidade certas) ----
  let storeDots = createMemoryStore();
  await App.saveRecord(storeDots, { type: 'atividade', name: 'A', date: '2026-08-10', time: { start: { hour: 9, minute: 0 } }, priority: 'alta' });
  await App.saveRecord(storeDots, { type: 'atividade', name: 'B', date: '2026-08-10', time: { start: { hour: 14, minute: 0 } }, priority: 'media' });
  await App.saveRecord(storeDots, { type: 'atividade', name: 'C', date: '2026-08-11', time: { start: { hour: 9, minute: 0 } }, priority: 'baixa' });
  const porDia = await App.getPriorityByDay(storeDots, '2026-08-01', '2026-08-31');
  check('dia com 2 itens: lista com 2 prioridades', porDia['2026-08-10'].length === 2);
  check('dia com 2 itens: niveis corretos (alta e media)', porDia['2026-08-10'].includes('alta') && porDia['2026-08-10'].includes('media'));
  check('dia com 1 item: lista com 1 prioridade (baixa)', JSON.stringify(porDia['2026-08-11']) === JSON.stringify(['baixa']));
  check('dia sem prioridade: nao aparece no mapa', porDia['2026-08-12'] === undefined);

  // ---- "sexta que vem": ambiguidade resolvida por app.js (2 opcoes) ----
  const draftQueVem = App.interpretMessage('medico sexta que vem', ref)[0]; // ref = terca 28/07/2026
  check('sexta que vem: draft com kind ambiguo', draftQueVem.date.kind === 'weekday-que-vem');
  const resolvedQueVem = App.resolveCommandDate(draftQueVem.date, ref);
  check('sexta que vem: app.js devolve ambiguousOptions (2 datas)', resolvedQueVem.ambiguousOptions && resolvedQueVem.ambiguousOptions.length === 2);
  check('sexta que vem: primeira opcao = essa sexta (31/07)', resolvedQueVem.ambiguousOptions[0] === '2026-07-31');
  check('sexta que vem: segunda opcao = sexta seguinte (07/08)', resolvedQueVem.ambiguousOptions[1] === '2026-08-07');
  check('sexta que vem: ambiguousKind identificado', resolvedQueVem.ambiguousKind === 'weekday-que-vem');

  // ---- Ponta a ponta: "exceto [dia]" realmente exclui o dia da agenda ----
  let storeExceto = createMemoryStore();
  const draftExceto = App.interpretMessage('academia as 16hrs seg a sexta exceto quinta', ref, 'atividade')[0];
  check('exceto: rascunho completo', App.draftIsComplete(draftExceto));
  const recExceto = App.draftToRecord(draftExceto, null, Occ.toDateStr(ref));
  await App.saveRecord(storeExceto, recExceto);
  const segundaView = await App.getDay(storeExceto, '2026-08-03'); // segunda
  const quintaView = await App.getDay(storeExceto, '2026-08-06'); // quinta
  check('exceto: aparece normalmente na segunda', segundaView.some(o => o.name === 'academia'));
  check('exceto: NAO aparece na quinta (excluida)', !quintaView.some(o => o.name === 'academia'));

  // ---- Ponta a ponta: "exceto dia N" (data especifica) exclui so
  // aquela ocorrencia, sem virar a data principal do cadastro nem
  // bagunçar o horario ----
  let storeExcetoDia = createMemoryStore();
  const draftExcetoDia = App.interpretMessage('academia toda segunda exceto dia 3 as 7h', ref, 'atividade')[0];
  check('exceto dia N: rascunho completo (data nao fica pendente)', App.draftIsComplete(draftExcetoDia));
  const recExcetoDia = App.draftToRecord(draftExcetoDia, null, Occ.toDateStr(ref));
  check('exceto dia N: exception ja vem pronta no registro salvo', recExcetoDia.exceptions['2026-08-03'] && recExcetoDia.exceptions['2026-08-03'].deleted === true);
  check('exceto dia N: horario correto (7h, nao virou intervalo)', recExcetoDia.time.start.hour === 7 && !recExcetoDia.time.end);
  await App.saveRecord(storeExcetoDia, recExcetoDia);
  const segunda3 = await App.getDay(storeExcetoDia, '2026-08-03'); // segunda excluida
  const segunda10 = await App.getDay(storeExcetoDia, '2026-08-10'); // segunda seguinte, normal
  check('exceto dia N: dia 3 realmente vazio na agenda', !segunda3.some(o => o.name === 'academia'));
  check('exceto dia N: dia 10 continua normal', segunda10.some(o => o.name === 'academia'));

  // ---- editRecord: edicao inline de uma atividade avulsa (calendario) ----
  let storeEditRecord = createMemoryStore();
  const consulta = await App.saveRecord(storeEditRecord, {
    type: 'atividade', name: 'Consulta', date: '2026-08-12',
    time: { start: { hour: 10, minute: 0 } }, priority: null,
  });
  const editado = await App.editRecord(storeEditRecord, consulta.id, {
    name: 'Consulta odontologica', time: { start: { hour: 11, minute: 30 } }, priority: 'alta',
  });
  check('editRecord: retorna o registro ja atualizado', editado.name === 'Consulta odontologica' && editado.priority === 'alta');
  const diaConsulta = await App.getDay(storeEditRecord, '2026-08-12');
  check('editRecord: reflete na agenda com nome, horario e prioridade novos', diaConsulta.some(o => o.name === 'Consulta odontologica' && o.time.start.hour === 11 && o.priority === 'alta'));

  // ---- Recorrencia mensal por posicao ("toda primeira sexta-feira do
  // mes") de ponta a ponta — antes só a interpretação da frase pelo
  // parser era testada, nunca o cálculo real das datas ----
  let storeMensal = createMemoryStore();
  const draftMensal = App.interpretMessage('reuniao de diretoria toda primeira sexta-feira do mes as 14h', ref, 'atividade')[0];
  check('recorrencia mensal: rascunho completo', App.draftIsComplete(draftMensal));
  check('recorrencia mensal: tipo correto', draftMensal.recurrence.type === 'monthly-weekday');
  const recMensal = App.draftToRecord(draftMensal, null, Occ.toDateStr(ref));
  await App.saveRecord(storeMensal, recMensal);
  // 1a sexta de agosto/2026 = dia 7; 1a sexta de setembro/2026 = dia 4
  const primeiraSextaAgo = await App.getDay(storeMensal, '2026-08-07');
  const naoSextaAgo = await App.getDay(storeMensal, '2026-08-14'); // 2a sexta, nao deve aparecer
  const primeiraSextaSet = await App.getDay(storeMensal, '2026-09-04');
  check('recorrencia mensal: aparece na 1a sexta de agosto', primeiraSextaAgo.some(o => o.name === 'reuniao de diretoria'));
  check('recorrencia mensal: NAO aparece na 2a sexta de agosto', !naoSextaAgo.some(o => o.name === 'reuniao de diretoria'));
  check('recorrencia mensal: aparece na 1a sexta de setembro (mes seguinte)', primeiraSextaSet.some(o => o.name === 'reuniao de diretoria'));

  // ---- Recorrencia por intervalo ("de 15 em 15 dias") de ponta a ponta ----
  let storeIntervalo = createMemoryStore();
  const draftIntervalo = App.interpretMessage('remedio de 15 em 15 dias as 8h', ref, 'atividade')[0];
  check('intervalo: rascunho completo', App.draftIsComplete(draftIntervalo));
  const recIntervalo = App.draftToRecord(draftIntervalo, null, Occ.toDateStr(ref)); // ref = 28/07/2026
  await App.saveRecord(storeIntervalo, recIntervalo);
  const diaInicioIntervalo = await App.getDay(storeIntervalo, '2026-07-28'); // dia 0 (inicio)
  const dia15DepoisIntervalo = await App.getDay(storeIntervalo, '2026-08-12'); // dia 15
  const diaMeioIntervalo = await App.getDay(storeIntervalo, '2026-08-05'); // dia 8 (nao deveria aparecer)
  check('intervalo: aparece no dia de inicio', diaInicioIntervalo.some(o => o.name === 'remedio'));
  check('intervalo: aparece 15 dias depois', dia15DepoisIntervalo.some(o => o.name === 'remedio'));
  check('intervalo: NAO aparece num dia do meio', !diaMeioIntervalo.some(o => o.name === 'remedio'));

  // ---- "toda semana" sem dia: fluxo completo (pergunta -> resposta
  // vira recorrencia semanal de verdade, mesmo respondendo 1 dia so) ----
  const draftSemanaIncompleta = App.interpretMessage('ingles toda semana as 19h', ref, 'atividade')[0];
  check('toda semana sem dia: fica marcada como incompleta', draftSemanaIncompleta.recurrenceIncomplete === 'weekly-no-day');
  const wlResposta = P.extractWeekdayList(P.normalize('segunda')); // resposta do usuario ao ser perguntado
  check('toda semana sem dia: resposta de 1 dia so e reconhecida', wlResposta && JSON.stringify(wlResposta.days) === JSON.stringify([1]));

  // ---- Bug achado durante essa auditoria: "de/do/da" que faz parte
  // DE VERDADE do nome da atividade estava sendo cortado (a limpeza de
  // conectores era global demais). Confirma que ficou corrigido. ----
  const nomesComDe = [
    ['aula de ingles as 18h', 'aula de ingles'],
    ['conta de luz dia 10', 'conta de luz'],
    ['aula de reforco terca as 15h', 'aula de reforco'],
  ];
  for (const [texto, esperado] of nomesComDe) {
    const d = App.interpretMessage(texto, ref, 'atividade')[0];
    check(`nome preserva "de" de verdade: "${texto}"`, d.name === esperado);
  }

  console.log(`\n${pass} passaram, ${fail} falharam de ${pass + fail} testes.`);
  process.exit(fail > 0 ? 1 : 0);
}

run();
