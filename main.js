// ============================================================
// S.txt — main.js (inicialização + navegação entre abas)
// ============================================================

(function () {
  const tabButtons = document.querySelectorAll('.tab-btn');
  const screens = {
    principal: document.getElementById('screen-principal'),
    calendario: document.getElementById('screen-calendario'),
    hoje: document.getElementById('screen-hoje'),
    prioridades: document.getElementById('screen-prioridades'),
  };

  let activeTab = 'principal';

  function setTopbarDate() {
    const el = document.getElementById('topbar-date');
    const d = STXTOccurrences.fromDateStr(STXT.todayStr());
    el.innerHTML = `<span>${STXT.WEEKDAYS_FULL[d.getDay()]}</span><span>${STXT.formatDayMonth(STXT.todayStr())}</span>`;
  }

  async function switchTab(tab) {
    activeTab = tab;
    Object.keys(screens).forEach(key => {
      screens[key].hidden = key !== tab;
    });
    tabButtons.forEach(btn => btn.classList.toggle('active', btn.dataset.tab === tab));

    if (tab === 'calendario') await STXTCalendar.render();
    if (tab === 'hoje') await STXTHoje.render();
    if (tab === 'prioridades') await STXTPrioridades.render();
  }

  tabButtons.forEach(btn => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  // Quando algo é salvo/editado/excluído em qualquer tela, as demais
  // abas precisam recalcular na próxima vez que forem abertas.
  window.STXTOnDataChanged = function () {
    if (activeTab === 'hoje') STXTHoje.render();
    if (activeTab === 'prioridades') STXTPrioridades.render();
    if (activeTab === 'calendario') STXTCalendar.render();
  };

  window.STXTSwitchTab = switchTab;

  setTopbarDate();
  STXTPrincipal.init();

  // Registra o service worker (funcionamento offline / instalação PWA)
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('sw.js').catch(() => {
        // Falha silenciosa: app continua funcionando sem cache offline
      });
    });
  }
})();
