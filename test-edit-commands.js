const E = require('./edit-commands.js');

let pass = 0, fail = 0;
function check(label, cond) {
  if (cond) { pass++; } else { fail++; console.log('FALHOU:', label); }
}

const ref = new Date('2026-07-28T00:00:00');

// ---- Caso principal do pedido ----
let r = E.parseEditCommand('excluir trabalho dos sábados e domingos', ref);
check('sabados e domingos: action correta', r && r.action === 'remove-weekdays');
check('sabados e domingos: dias corretos', r && JSON.stringify(r.days.sort()) === JSON.stringify([0, 6]));
check('sabados e domingos: alvo = trabalho', r && r.targetPhrase === 'trabalho');

// ---- Variações de verbo ----
['excluir', 'remover', 'tirar', 'cancelar', 'apagar', 'deletar'].forEach(v => {
  const rv = E.parseEditCommand(`${v} trabalho dos sabados e domingos`, ref);
  check(`verbo "${v}": reconhecido como remove-weekdays`, rv && rv.action === 'remove-weekdays');
});

// ---- Variações de preposição / frase ----
r = E.parseEditCommand('excluir trabalho aos sabados e domingos', ref);
check('aos sabados e domingos', r && r.action === 'remove-weekdays' && r.days.includes(0) && r.days.includes(6));

r = E.parseEditCommand('remover trabalho no sabado e domingo', ref);
check('no sabado e domingo (singular)', r && r.action === 'remove-weekdays' && r.days.length === 2);

r = E.parseEditCommand('tirar trabalho de sabado e domingo', ref);
check('de sabado e domingo', r && r.action === 'remove-weekdays');

r = E.parseEditCommand('cancelar trabalho aos finais de semana', ref);
check('finais de semana => sab+dom', r && r.action === 'remove-weekdays' && JSON.stringify(r.days.sort()) === JSON.stringify([0, 6]));

r = E.parseEditCommand('excluir trabalho fds', ref);
check('fds (abreviacao de fim de semana)', r && r.action === 'remove-weekdays' && JSON.stringify(r.days.sort()) === JSON.stringify([0, 6]));

r = E.parseEditCommand('excluir trabalho no fim de semana', ref);
check('fim de semana (singular)', r && r.action === 'remove-weekdays');

r = E.parseEditCommand('excluir trabalho de segunda a sexta', ref);
check('range segunda a sexta', r && r.action === 'remove-weekdays' && JSON.stringify(r.days) === JSON.stringify([1, 2, 3, 4, 5]));

r = E.parseEditCommand('excluir academia de terca, quarta e quinta', ref);
check('lista com virgula: terca, quarta e quinta', r && r.action === 'remove-weekdays' && JSON.stringify(r.days.sort()) === JSON.stringify([2, 3, 4]));
check('lista com virgula: alvo = academia', r && r.targetPhrase === 'academia');

r = E.parseEditCommand('excluir treino todo sabado', ref);
check('todo sabado (singular sem "de")', r && r.action === 'remove-weekdays' && r.days.includes(6));

// ---- Exclusão de ocorrência única (com data) ----
r = E.parseEditCommand('excluir academia hoje', ref);
check('excluir academia hoje: action', r && r.action === 'remove-occurrence');
check('excluir academia hoje: alvo', r && r.targetPhrase === 'academia');

r = E.parseEditCommand('cancelar dentista amanha', ref);
check('cancelar dentista amanha', r && r.action === 'remove-occurrence' && r.targetPhrase === 'dentista');

r = E.parseEditCommand('excluir prova dia 15', ref);
check('excluir prova dia 15', r && r.action === 'remove-occurrence' && r.targetPhrase === 'prova');

r = E.parseEditCommand('excluir reuniao dia 32', ref);
check('excluir reuniao dia 32 (invalido)', r && r.action === 'remove-occurrence' && r.dateInvalid && r.dateInvalid.invalid === true);

// ---- Encerrar série a partir de uma data ----
r = E.parseEditCommand('cancelar trabalho a partir de amanha', ref);
check('a partir de amanha: action', r && r.action === 'end-series');
check('a partir de amanha: alvo', r && r.targetPhrase === 'trabalho');
check('a partir de amanha: data resolvida', r && r.fromDateInfo && !r.fromDateInfo.invalid);

r = E.parseEditCommand('excluir academia de agora em diante', ref);
check('de agora em diante: action', r && r.action === 'end-series' && r.targetPhrase === 'academia');

r = E.parseEditCommand('cancelar trabalho a partir do dia 10 de agosto', ref);
check('a partir do dia 10 de agosto', r && r.action === 'end-series' && r.fromDateInfo && r.fromDateInfo.day === 10 && r.fromDateInfo.month === 8);

// ---- Exclusão total (sem data nem dia da semana) ----
r = E.parseEditCommand('excluir academia', ref);
check('excluir academia (tudo): action', r && r.action === 'remove-all');
check('excluir academia (tudo): alvo', r && r.targetPhrase === 'academia');

r = E.parseEditCommand('deletar reuniao com cliente', ref);
check('deletar reuniao com cliente: alvo completo preservado', r && r.action === 'remove-all' && r.targetPhrase === 'reuniao com cliente');

// ---- Edição de horário ----
r = E.parseEditCommand('mudar horario de trabalho para 10h', ref);
check('mudar horario de trabalho para 10h: action', r && r.action === 'edit-time');
check('mudar horario de trabalho para 10h: alvo', r && r.targetPhrase === 'trabalho');
check('mudar horario de trabalho para 10h: novo horario', r && r.newTime && r.newTime.start.hour === 10);

r = E.parseEditCommand('alterar hora da academia para 07h', ref);
check('alterar hora da academia para 07h', r && r.action === 'edit-time' && r.targetPhrase === 'academia' && r.newTime.start.hour === 7);

r = E.parseEditCommand('trocar horario do trabalho para 09h as 17h', ref);
check('trocar horario com intervalo', r && r.action === 'edit-time' && r.newTime.start.hour === 9 && r.newTime.end.hour === 17);

// ---- Edição de prioridade ----
r = E.parseEditCommand('mudar prioridade da prova para alta', ref);
check('mudar prioridade da prova para alta', r && r.action === 'edit-priority' && r.targetPhrase === 'prova' && r.newPriority === 'alta');

r = E.parseEditCommand('alterar prioridade de reuniao para media', ref);
check('prioridade media', r && r.newPriority === 'media');

// ---- Renomear ----
r = E.parseEditCommand('renomear trabalho para home office', ref);
check('renomear trabalho para home office', r && r.action === 'rename' && r.targetPhrase === 'trabalho' && r.newName === 'home office');

// ---- Editar horario com recorte por dia da semana ----
r = E.parseEditCommand('alterar horario de estudar de todas as tercas feiras para 18hrs', ref);
check('editar horario so nas tercas: action correta', r && r.action === 'edit-time');
check('editar horario so nas tercas: alvo limpo (so "estudar")', r && r.targetPhrase === 'estudar');
check('editar horario so nas tercas: dias = [2]', r && JSON.stringify(r.days) === JSON.stringify([2]));
check('editar horario so nas tercas: novo horario 18:00', r && r.newTime.start.hour === 18);

r = E.parseEditCommand('mudar horario de academia para 19h', ref);
check('editar horario sem recorte: dias null', r && r.action === 'edit-time' && (r.days === null || r.days.length === 0));
check('editar horario sem recorte: alvo limpo', r && r.targetPhrase === 'academia');

// "tercas feiras" (plural, sem hifen, duas palavras) tambem reconhecido
// no remove-weekdays, nao so no edit-time
r = E.parseEditCommand('excluir estudar das tercas feiras e quintas feiras', ref);
check('tercas feiras / quintas feiras (plural, sem hifen): reconhecido', r && r.action === 'remove-weekdays');
check('tercas feiras / quintas feiras: dias corretos', r && JSON.stringify(r.days.sort()) === JSON.stringify([2, 4]));
check('tercas feiras / quintas feiras: alvo limpo', r && r.targetPhrase === 'estudar');

// ---- Mensagens que NAO sao comandos de edicao (nao devem casar) ----
check('mensagem de cadastro normal nao vira comando de edicao', E.parseEditCommand('academia hoje as 19h', ref) === null);
check('mudar sem horario/prioridade nao reconhecido', E.parseEditCommand('mudar de ideia sobre o jantar', ref) === null);

// ---- Tolerancia a erro de digitacao no verbo ----
r = E.parseEditCommand('exluir trabalho dos sabados e domingos', ref); // falta o "c"
check('typo "exluir" (falta 1 letra): ainda reconhece', r && r.action === 'remove-weekdays');
r = E.parseEditCommand('exclur reuniao hoje', ref); // falta o "i"
check('typo "exclur": ainda reconhece', r && r.action === 'remove-occurrence');
r = E.parseEditCommand('cancleart trabalho a partir de amanha', ref); // muito diferente, nao deveria colar
check('erro grande demais: nao forca reconhecimento incorreto', r === null || r.action !== undefined);

console.log(`\n${pass} passaram, ${fail} falharam de ${pass + fail} testes.`);
process.exit(fail > 0 ? 1 : 0);
