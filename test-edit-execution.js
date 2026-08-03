const App = require('./app.js');
const E = require('./edit-commands.js');
const { createMemoryStore } = require('./store-memory.js');
const Occ = require('./occurrences.js');

let pass = 0, fail = 0;
function check(label, cond) {
  if (cond) { pass++; } else { fail++; console.log('FALHOU:', label); }
}

const ref = new Date('2026-07-28T00:00:00'); // terça-feira

async function run() {
  // ------------------------------------------------------------
  // Cenário do pedido: "trabalho todos os dias das 09h às 18h" e
  // depois "excluir trabalho dos sábados e domingos"
  // ------------------------------------------------------------
  let store = createMemoryStore();
  const trabalho = await App.saveRecord(store, {
    type: 'atividade', name: 'Trabalho',
    recurrence: { type: 'daily' }, startDate: '2026-07-01', endDate: null,
    time: { start: { hour: 9, minute: 0 }, end: { hour: 18, minute: 0 } },
    priority: null, exceptions: {},
  });

  // Antes da edição: aparece todos os dias, inclusive sábado/domingo
  let sabadoAntes = await App.getDay(store, '2026-08-01'); // sábado
  check('antes da edicao: trabalho aparece no sabado', sabadoAntes.some(o => o.name === 'Trabalho'));

  const cmd = E.parseEditCommand('excluir trabalho dos sábados e domingos', ref);
  check('comando parseado corretamente', cmd.action === 'remove-weekdays');

  const matches = await App.findMatchingRecords(store, cmd.targetPhrase, { type: 'atividade' });
  check('achou exatamente 1 atividade "trabalho"', matches.length === 1 && matches[0].id === trabalho.id);

  const result = await App.executeEditCommand(store, cmd, matches[0]);
  check('execucao ok', result.ok === true);
  check('recorrencia convertida pra weekly sem sab/dom', JSON.stringify(result.record.recurrence.days.sort()) === JSON.stringify([1, 2, 3, 4, 5]));

  const sabadoDepois = await App.getDay(store, '2026-08-01'); // sábado
  const segundaDepois = await App.getDay(store, '2026-08-03'); // segunda
  check('depois da edicao: nao aparece mais no sabado', !sabadoDepois.some(o => o.name === 'Trabalho'));
  check('depois da edicao: continua aparecendo na segunda', segundaDepois.some(o => o.name === 'Trabalho'));

  // ------------------------------------------------------------
  // Remover dias de uma serie ja semanal (segunda a sexta -> so seg/qua/sex)
  // ------------------------------------------------------------
  let store2 = createMemoryStore();
  const academia = await App.saveRecord(store2, {
    type: 'atividade', name: 'Academia',
    recurrence: { type: 'weekly', days: [1, 2, 3, 4, 5] }, startDate: '2026-07-01', endDate: null,
    time: { start: { hour: 7, minute: 0 } }, priority: null, exceptions: {},
  });
  const cmd2 = E.parseEditCommand('remover academia de terca e quinta', ref);
  const matches2 = await App.findMatchingRecords(store2, cmd2.targetPhrase, { type: 'atividade' });
  const result2 = await App.executeEditCommand(store2, cmd2, matches2[0]);
  check('academia: sobra seg/qua/sex', JSON.stringify(result2.record.recurrence.days.sort()) === JSON.stringify([1, 3, 5]));

  // ------------------------------------------------------------
  // Excluir uma ocorrencia unica de uma serie recorrente
  // ------------------------------------------------------------
  let store3 = createMemoryStore();
  const yoga = await App.saveRecord(store3, {
    type: 'atividade', name: 'Yoga',
    recurrence: { type: 'daily' }, startDate: '2026-07-01', endDate: null,
    time: { start: { hour: 6, minute: 30 } }, priority: null, exceptions: {},
  });
  const cmd3 = E.parseEditCommand('excluir yoga amanha', ref); // ref = 28/07 (terca) -> amanha = 29/07
  const matches3 = await App.findMatchingRecords(store3, cmd3.targetPhrase, { type: 'atividade' });
  const resolved3 = App.resolveCommandDate(cmd3.dateInfo, ref);
  check('data resolvida (amanha)', resolved3.resolvedDate === '2026-07-29');
  const result3 = await App.executeEditCommand(store3, { ...cmd3, resolvedDate: resolved3.resolvedDate }, matches3[0]);
  check('exclusao unica: ok', result3.ok === true);
  const dia29 = await App.getDay(store3, '2026-07-29');
  const dia30 = await App.getDay(store3, '2026-07-30');
  check('yoga sumiu so no dia 29', !dia29.some(o => o.name === 'Yoga'));
  check('yoga continua no dia 30', dia30.some(o => o.name === 'Yoga'));

  // ------------------------------------------------------------
  // Encerrar serie a partir de uma data ("cancelar X a partir de amanha")
  // ------------------------------------------------------------
  let store4 = createMemoryStore();
  await App.saveRecord(store4, {
    type: 'atividade', name: 'Estagio',
    recurrence: { type: 'daily' }, startDate: '2026-07-01', endDate: null,
    time: { start: { hour: 14, minute: 0 } }, priority: null, exceptions: {},
  });
  const cmd4 = E.parseEditCommand('cancelar estagio a partir de amanha', ref);
  const matches4 = await App.findMatchingRecords(store4, cmd4.targetPhrase, { type: 'atividade' });
  const resolved4 = App.resolveCommandDate(cmd4.fromDateInfo, ref);
  await App.executeEditCommand(store4, { ...cmd4, resolvedDate: resolved4.resolvedDate }, matches4[0]);
  const hojeEstagio = await App.getDay(store4, '2026-07-28');
  const amanhaEstagio = await App.getDay(store4, '2026-07-29');
  check('encerrar a partir de amanha: hoje ainda tem', hojeEstagio.some(o => o.name === 'Estagio'));
  check('encerrar a partir de amanha: amanha ja nao tem mais', !amanhaEstagio.some(o => o.name === 'Estagio'));

  // ------------------------------------------------------------
  // Excluir atividade inteira (avulsa, nao recorrente)
  // ------------------------------------------------------------
  let store5 = createMemoryStore();
  const dentista = await App.saveRecord(store5, {
    type: 'atividade', name: 'Dentista', date: '2026-08-05',
    time: { start: { hour: 15, minute: 0 } }, priority: null,
  });
  const cmd5 = E.parseEditCommand('excluir dentista', ref);
  const matches5 = await App.findMatchingRecords(store5, cmd5.targetPhrase, { type: 'atividade' });
  check('excluir dentista: achou o registro certo', matches5.length === 1 && matches5[0].id === dentista.id);
  await App.executeEditCommand(store5, cmd5, matches5[0]);
  const dia0805 = await App.getDay(store5, '2026-08-05');
  check('dentista removido por completo', !dia0805.some(o => o.name === 'Dentista'));

  // ------------------------------------------------------------
  // Renomear, mudar horario e mudar prioridade
  // ------------------------------------------------------------
  let store6 = createMemoryStore();
  const trabalho2 = await App.saveRecord(store6, {
    type: 'atividade', name: 'Trabalho',
    recurrence: { type: 'weekly', days: [1, 2, 3, 4, 5] }, startDate: '2026-07-01', endDate: null,
    time: { start: { hour: 9, minute: 0 }, end: { hour: 18, minute: 0 } }, priority: null, exceptions: {},
  });
  const cmdRename = E.parseEditCommand('renomear trabalho para home office', ref);
  const matchesRename = await App.findMatchingRecords(store6, cmdRename.targetPhrase, { type: 'atividade' });
  const resultRename = await App.executeEditCommand(store6, cmdRename, matchesRename[0]);
  check('renomear: novo nome aplicado', resultRename.record.name === 'home office');

  const cmdTime = E.parseEditCommand('mudar horario de home office para 10h as 16h', ref);
  const matchesTime = await App.findMatchingRecords(store6, cmdTime.targetPhrase, { type: 'atividade' });
  check('achou pelo novo nome apos renomear', matchesTime.length === 1);
  const resultTime = await App.executeEditCommand(store6, cmdTime, matchesTime[0]);
  check('horario atualizado', resultTime.record.time.start.hour === 10 && resultTime.record.time.end.hour === 16);

  const cmdPrio = E.parseEditCommand('mudar prioridade de home office para alta', ref);
  const matchesPrio = await App.findMatchingRecords(store6, cmdPrio.targetPhrase, { type: 'atividade' });
  const resultPrio = await App.executeEditCommand(store6, cmdPrio, matchesPrio[0]);
  check('prioridade atualizada', resultPrio.record.priority === 'alta');

  // ------------------------------------------------------------
  // Ambiguidade: duas atividades batendo com a mesma frase-alvo
  // ------------------------------------------------------------
  let store7 = createMemoryStore();
  await App.saveRecord(store7, { type: 'atividade', name: 'Academia', recurrence: { type: 'daily' }, startDate: '2026-07-01', endDate: null, time: { start: { hour: 7, minute: 0 } }, priority: null, exceptions: {} });
  await App.saveRecord(store7, { type: 'atividade', name: 'Academia da tarde', recurrence: { type: 'daily' }, startDate: '2026-07-01', endDate: null, time: { start: { hour: 18, minute: 0 } }, priority: null, exceptions: {} });
  const matchesAmbiguo = await App.findMatchingRecords(store7, 'academia', { type: 'atividade' });
  check('ambiguidade: encontra as duas', matchesAmbiguo.length === 2);

  // ------------------------------------------------------------
  // Editar horario so em dias especificos de uma serie semanal
  // (ex: "estudar" seg-sex as 07h, mudar so a terca pra 18h)
  // ------------------------------------------------------------
  let store9 = createMemoryStore();
  const estudar = await App.saveRecord(store9, {
    type: 'atividade', name: 'Estudar',
    recurrence: { type: 'weekly', days: [1, 2, 3, 4, 5] }, startDate: '2026-07-01', endDate: null,
    time: { start: { hour: 7, minute: 0 } }, priority: null, exceptions: {},
  });
  const cmd9 = E.parseEditCommand('alterar horario de estudar de todas as tercas feiras para 18hrs', ref);
  const matches9 = await App.findMatchingRecords(store9, cmd9.targetPhrase, { type: 'atividade' });
  check('editar horario por dia: achou "estudar"', matches9.length === 1 && matches9[0].id === estudar.id);
  const result9 = await App.executeEditCommand(store9, cmd9, matches9[0]);
  check('editar horario por dia: execucao ok', result9.ok === true);
  check('editar horario por dia: serie original fica sem terca', JSON.stringify(result9.record.recurrence.days.sort()) === JSON.stringify([1, 3, 4, 5]));
  check('editar horario por dia: serie original mantem horario antigo', result9.record.time.start.hour === 7);
  check('editar horario por dia: nova serie criada so com terca', result9.splitRecord && JSON.stringify(result9.splitRecord.recurrence.days) === JSON.stringify([2]));
  check('editar horario por dia: nova serie no horario novo', result9.splitRecord.time.start.hour === 18);
  check('editar horario por dia: nova serie com o mesmo nome', result9.splitRecord.name === 'Estudar');

  const segundaEstudar = await App.getDay(store9, '2026-08-03'); // segunda
  const tercaEstudar = await App.getDay(store9, '2026-08-04'); // terca
  const segundaReg = segundaEstudar.find(o => o.name === 'Estudar');
  const tercaReg = tercaEstudar.find(o => o.name === 'Estudar');
  check('depois do split: segunda continua as 07h', segundaReg && segundaReg.time.start.hour === 7);
  check('depois do split: terca passa a ser as 18h', tercaReg && tercaReg.time.start.hour === 18);

  // ------------------------------------------------------------
  // Editar horario por dia que a serie nao tem (erro)
  // ------------------------------------------------------------
  let store10 = createMemoryStore();
  await App.saveRecord(store10, {
    type: 'atividade', name: 'Ingles',
    recurrence: { type: 'weekly', days: [1, 3] }, startDate: '2026-07-01', endDate: null,
    time: { start: { hour: 19, minute: 0 } }, priority: null, exceptions: {},
  });
  const cmd10 = E.parseEditCommand('mudar horario de ingles de sabado para 10h', ref);
  const matches10 = await App.findMatchingRecords(store10, cmd10.targetPhrase, { type: 'atividade' });
  const result10 = await App.executeEditCommand(store10, cmd10, matches10[0]);
  check('editar horario em dia que a serie nao tem: erro claro', result10.error === 'dias-nao-aplicavel');

  // ------------------------------------------------------------
  // Erro: tentar remover dias de uma atividade que nao e recorrente
  // ------------------------------------------------------------
  let store8 = createMemoryStore();
  await App.saveRecord(store8, { type: 'atividade', name: 'Prova', date: '2026-08-05', time: { start: { hour: 9, minute: 0 } }, priority: null });
  const cmd8 = E.parseEditCommand('excluir prova dos sabados', ref);
  const matches8 = await App.findMatchingRecords(store8, cmd8.targetPhrase, { type: 'atividade' });
  const result8 = await App.executeEditCommand(store8, cmd8, matches8[0]);
  check('erro claro ao tentar remover dias de atividade nao recorrente', result8.error === 'nao-recorrente');

  // ------------------------------------------------------------
  // "excluir X" (remove-all): apaga o registro inteiro de vez.
  // Só a interpretação da frase era testada antes — aqui confere que
  // o dado É REALMENTE apagado do armazenamento.
  // ------------------------------------------------------------
  let store11 = createMemoryStore();
  const cinema = await App.saveRecord(store11, { type: 'atividade', name: 'Cinema', date: '2026-08-10', time: { start: { hour: 20, minute: 0 } }, priority: null });
  const cmd11 = E.parseEditCommand('excluir cinema', ref);
  const matches11 = await App.findMatchingRecords(store11, cmd11.targetPhrase, {});
  check('remove-all: acha o registro certo', matches11.length === 1 && matches11[0].id === cinema.id);
  const result11 = await App.executeEditCommand(store11, cmd11, matches11[0]);
  check('remove-all: execucao ok', result11.ok === true);
  const todosDepoisRemoveAll = await store11.getAll();
  check('remove-all: registro realmente sumiu do armazenamento', !todosDepoisRemoveAll.some(r => r.id === cinema.id));
  const diaCinema = await App.getDay(store11, '2026-08-10');
  check('remove-all: nao aparece mais na agenda', !diaCinema.some(o => o.name === 'Cinema'));

  // ------------------------------------------------------------
  // "renomear X para Y": muda só o nome, mantém tudo mais igual.
  // ------------------------------------------------------------
  let store12 = createMemoryStore();
  const trabalhoAntigo = await App.saveRecord(store12, {
    type: 'atividade', name: 'Trabalho',
    recurrence: { type: 'weekly', days: [1, 2, 3, 4, 5] }, startDate: '2026-07-01', endDate: null,
    time: { start: { hour: 9, minute: 0 } }, priority: 'alta', exceptions: {},
  });
  const cmd12 = E.parseEditCommand('renomear trabalho para home office', ref);
  const matches12 = await App.findMatchingRecords(store12, cmd12.targetPhrase, { type: 'atividade' });
  const result12 = await App.executeEditCommand(store12, cmd12, matches12[0]);
  check('rename: execucao ok', result12.ok === true);
  check('rename: nome realmente mudou', result12.record.name === 'home office');
  check('rename: horario e prioridade continuam iguais', result12.record.time.start.hour === 9 && result12.record.priority === 'alta');
  const diaTrabalho = await App.getDay(store12, '2026-08-03'); // segunda
  check('rename: aparece na agenda com o nome novo', diaTrabalho.some(o => o.name === 'home office'));
  check('rename: registro salvo no store ja reflete o nome novo', (await store12.get(trabalhoAntigo.id)).name === 'home office');

  // ------------------------------------------------------------
  // "mudar prioridade de X para Y": muda só a prioridade.
  // ------------------------------------------------------------
  let store13 = createMemoryStore();
  await App.saveRecord(store13, { type: 'lembrete', name: 'Pagar boleto', date: '2026-08-05', priority: null });
  const cmd13 = E.parseEditCommand('mudar prioridade de pagar boleto para alta', ref);
  const matches13 = await App.findMatchingRecords(store13, cmd13.targetPhrase, {});
  const result13 = await App.executeEditCommand(store13, cmd13, matches13[0]);
  check('edit-priority: execucao ok', result13.ok === true);
  check('edit-priority: prioridade realmente mudou', result13.record.priority === 'alta');
  const diaBoleto = await App.getDay(store13, '2026-08-05');
  check('edit-priority: aparece na agenda ja com a prioridade nova', diaBoleto.some(o => o.name === 'Pagar boleto' && o.priority === 'alta'));

  // ------------------------------------------------------------
  // Erros ainda não cobertos: remove-weekdays numa recorrência mensal
  // (não é semanal, então "excluir dia da semana" não faz sentido) e
  // remove-weekdays que apagaria TODOS os dias restantes.
  // ------------------------------------------------------------
  let store14 = createMemoryStore();
  await App.saveRecord(store14, {
    type: 'atividade', name: 'Aluguel',
    recurrence: { type: 'monthly-day', day: 5 }, startDate: '2026-07-01', endDate: null,
    time: null, priority: null, exceptions: {},
  });
  const cmd14 = E.parseEditCommand('excluir aluguel das segundas', ref);
  const matches14 = await App.findMatchingRecords(store14, cmd14.targetPhrase, {});
  const result14 = await App.executeEditCommand(store14, cmd14, matches14[0]);
  check('erro claro: remove-weekdays nao se aplica a recorrencia mensal por dia', result14.error === 'nao-compativel-semanal');

  let store15 = createMemoryStore();
  await App.saveRecord(store15, {
    type: 'atividade', name: 'Ingles',
    recurrence: { type: 'weekly', days: [2] }, startDate: '2026-07-01', endDate: null,
    time: { start: { hour: 19, minute: 0 } }, priority: null, exceptions: {},
  });
  const cmd15 = E.parseEditCommand('excluir ingles das tercas', ref);
  const matches15 = await App.findMatchingRecords(store15, cmd15.targetPhrase, {});
  const result15 = await App.executeEditCommand(store15, cmd15, matches15[0]);
  check('erro claro: remove-weekdays que apagaria todos os dias restantes', result15.error === 'ficaria-sem-nenhum-dia');

  // ------------------------------------------------------------
  // Erro: tentar mudar horário de um lembrete (lembrete não tem
  // horário — só data).
  // ------------------------------------------------------------
  let store16 = createMemoryStore();
  await App.saveRecord(store16, { type: 'lembrete', name: 'Renovar CNH', date: '2026-08-20', priority: null });
  const cmd16 = E.parseEditCommand('mudar horario de renovar cnh para 15h', ref);
  const matches16 = await App.findMatchingRecords(store16, cmd16.targetPhrase, {});
  const result16 = await App.executeEditCommand(store16, cmd16, matches16[0]);
  check('erro claro: lembrete nao tem horario pra mudar', result16.error === 'sem-horario-aplicavel');

  // ------------------------------------------------------------
  // Recorte de horario por dia da semana cobrindo TODOS os dias da
  // série: não deve dividir em duas séries à toa, só muda o horário
  // inteiro de uma vez (ramo diferente do teste de split que já existe).
  // ------------------------------------------------------------
  let store17 = createMemoryStore();
  await App.saveRecord(store17, {
    type: 'atividade', name: 'Yoga',
    recurrence: { type: 'weekly', days: [1, 3] }, startDate: '2026-07-01', endDate: null,
    time: { start: { hour: 7, minute: 0 } }, priority: null, exceptions: {},
  });
  const cmd17 = E.parseEditCommand('alterar horario de yoga de segunda e quarta para 8h', ref);
  const matches17 = await App.findMatchingRecords(store17, cmd17.targetPhrase, { type: 'atividade' });
  const result17 = await App.executeEditCommand(store17, cmd17, matches17[0]);
  check('recorte cobrindo todos os dias: nao divide em duas series', !result17.splitRecord);
  check('recorte cobrindo todos os dias: horario da serie inteira muda', result17.record.time.start.hour === 8);
  check('recorte cobrindo todos os dias: dias continuam os mesmos', JSON.stringify(result17.record.recurrence.days) === JSON.stringify([1, 3]));

  // ------------------------------------------------------------
  // Ação desconhecida (defensivo — parseEditCommand nunca gera isso
  // na prática, mas executeEditCommand precisa se comportar bem se
  // receber algo inesperado).
  // ------------------------------------------------------------
  const resultUnknown = await App.executeEditCommand(store17, { action: 'voar-pra-lua' }, matches17[0]);
  check('acao desconhecida: erro claro em vez de travar', resultUnknown.error === 'acao-desconhecida');

  console.log(`\n${pass} passaram, ${fail} falharam de ${pass + fail} testes.`);
  process.exit(fail > 0 ? 1 : 0);
}

run();
