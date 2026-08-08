// Панель кальянного мастера: схема зала, история смены, гости.

(async function () {
  await HL.loadPublicSettings();
  HL.el('#lounge-name').textContent = HL.settings.lounge_name || 'Aroma Friends';



  let currentStaff = null, brandsData = { all: [], featured: [] }, floorTables = [], floorBar = null;
  let boardMap = new Map(), gameLimitMin = 90, queueEnabled = true;
  let boardTimer = null, clockTimer = null, tickTimer = null;

  try {
    const me = await HL.api('/api/staff/me');
    currentStaff = me.staff;
    enterWorkMode();
  } catch (_) { renderLogin(); }

  HL.el('#logout-btn').onclick = async () => {
    await HL.api('/api/staff/logout', { method: 'POST' });
    location.reload();
  };
  HL.el('#help-btn').onclick = showHelp;

  // ---------- Вход ----------
  async function renderLogin() {
    HL.el('#login-view').classList.remove('hidden');
    ['#work-view', '#guest-view', '#logout-btn', '#user-chip', '#clock-wrap', '#help-btn']
      .forEach(s => HL.el(s).classList.add('hidden'));

    const list = HL.el('#masters-list');
    list.innerHTML = '';
    let masters = [];
    try { masters = await HL.api('/api/staff/masters'); } catch {}
    if (!masters.length) {
      list.appendChild(HL.h('div', { class: 'muted center' },
        'Мастеров нет. Попросите администратора добавить вас.'));
      return;
    }
    for (const m of masters) {
      const b = HL.h('button', {
        type: 'button', class: 'btn alt full',
        style: { padding: '16px', justifyContent: 'flex-start', fontSize: '16px' },
      }, [m.name]);
      b.onclick = () => askPassword(m);
      list.appendChild(b);
    }
  }

  async function askPassword(master) {
    try {
      const r = await HL.api('/api/staff/login-master', { method: 'POST', body: { id: master.id } });
      currentStaff = r.staff; enterWorkMode();
    } catch {
      const back = HL.el('#pwd-modal');
      HL.el('#pwd-title').textContent = master.name;
      const inp = HL.el('#pwd-input');
      inp.value = '';
      back.classList.add('show');
      setTimeout(() => inp.focus(), 50);
      const close = () => back.classList.remove('show');
      HL.el('#pwd-cancel').onclick = close;
      HL.el('#pwd-ok').onclick = async () => {
        try {
          const r = await HL.api('/api/staff/login-master', {
            method: 'POST', body: { id: master.id, password: inp.value },
          });
          currentStaff = r.staff; close(); enterWorkMode();
        } catch (e) { HL.err(e.message); }
      };
      inp.onkeydown = e => { if (e.key === 'Enter') HL.el('#pwd-ok').click(); };
    }
  }

  // ---------- Рабочий режим ----------
  async function enterWorkMode() {
    HL.el('#login-view').classList.add('hidden');
    ['#work-view', '#logout-btn', '#clock-wrap', '#help-btn']
      .forEach(s => HL.el(s).classList.remove('hidden'));
    const chip = HL.el('#user-chip');
    chip.textContent = currentStaff.name;
    chip.classList.remove('hidden');
    HL.el('#my-shift-chip').textContent = '👤 ' + currentStaff.name;

    try {
      brandsData = await HL.api('/api/tobacco/brands');
      if (Array.isArray(brandsData)) brandsData = { all: brandsData, featured: brandsData.slice(0, 5) };
    } catch { brandsData = { all: [], featured: [] }; }
    try {
      const f = await HL.api('/api/staff/floor');
      floorTables = f.tables || [];
      floorBar = f.bar || null;
    } catch { floorTables = []; floorBar = null; }
    try {
      const st = await HL.api('/api/public/settings');
      queueEnabled = st.staff_queue_enabled !== '0';
    } catch { queueEnabled = true; }

    setupTabs(); startClock(); startTick(); setupSearch(); setupHistory();
    await loadBoard();
    if (boardTimer) clearInterval(boardTimer);
    boardTimer = setInterval(loadBoard, 12000);
  }

  function setupTabs() {
    document.querySelectorAll('[data-stab]').forEach(tab => {
      tab.onclick = () => {
        document.querySelectorAll('[data-stab]').forEach(t => t.classList.remove('active'));
        tab.classList.add('active');
        ['floor', 'history', 'guests'].forEach(n => {
          HL.el('#stab-' + n).classList.toggle('hidden', n !== tab.dataset.stab);
        });
        if (tab.dataset.stab === 'history') loadHistory();
        if (tab.dataset.stab === 'guests' && !HL.el('#guests-list').children.length) loadGuests('');
      };
    });
  }

  function startClock() {
    if (clockTimer) clearInterval(clockTimer);
    const el = HL.el('#clock');
    const tz = HL.settings.timezone || 'Asia/Vladivostok';
    const t = () => { el.textContent = HL.fmtTimeInTz(new Date(), tz); };
    t(); clockTimer = setInterval(t, 1000);
  }

  function startTick() {
    if (tickTimer) clearInterval(tickTimer);
    tickTimer = setInterval(() => {
      document.querySelectorAll('.tbl[data-served]').forEach(el => {
        const iso = el.getAttribute('data-served');
        const t = el.querySelector('.tbl-timer');
        if (t) t.textContent = fmtElapsed(iso);   // общее время сессии
        // Лимит игрового стола отсчитывается от ПОСЛЕДНЕГО кальяна
        if (el.classList.contains('game')) {
          const lastIso = el.getAttribute('data-last') || iso;
          const m = elapsedMin(lastIso);
          el.classList.toggle('game-over', m >= gameLimitMin);
          el.classList.toggle('game-warn', m >= gameLimitMin - 10 && m < gameLimitMin);
        }
      });
    }, 1000);
  }

  function toDate(s) {
    if (!s) return null;
    const d = s.includes('T') ? new Date(s) : new Date(s.replace(' ', 'T') + 'Z');
    return isNaN(d.getTime()) ? null : d;
  }
  function elapsedMin(iso) {
    const d = toDate(iso); if (!d) return 0;
    return Math.floor((Date.now() - d.getTime()) / 60000);
  }
  function fmtElapsed(iso) {
    const d = toDate(iso); if (!d) return '00:00';
    const sec = Math.max(0, Math.floor((Date.now() - d.getTime()) / 1000));
    const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
    const p = n => String(n).padStart(2, '0');
    return h ? `${h}:${p(m)}:${p(s)}` : `${p(m)}:${p(s)}`;
  }

  // ---------- Схема зала ----------
  async function loadBoard() {
    let data;
    try { data = await HL.api('/api/staff/today-board'); } catch { return; }
    gameLimitMin = data.game_limit_minutes || 90;
    boardMap = new Map();
    for (const it of data.board) boardMap.set(it.table_number, it);
    renderFloor();
    renderQueue();
  }

  /**
   * Очередь на микс: столы, где гости уже сидят, но микс ещё НЕ записан.
   * Сортировка по времени прихода (кто раньше сел — тот выше).
   * Как только микс записан — стол исчезает из очереди.
   */
  function renderQueue() {
    const panel = HL.el('#queue-panel');
    const list = HL.el('#queue-list');
    if (!panel || !list) return;

    // Отключение блока через настройку
    if (queueEnabled === false) { panel.style.display = 'none'; return; }
    panel.style.display = '';

    const waiting = [...boardMap.values()]
      .filter(t => !t.has_mix)
      .sort((a, b) => {
        const ta = a.scanned_at || a.served_at || '';
        const tb = b.scanned_at || b.served_at || '';
        return ta.localeCompare(tb); // раньше пришёл — выше
      });

    list.innerHTML = '';
    if (!waiting.length) {
      list.appendChild(HL.h('div', { class: 'queue-empty' }, 'Все столы обслужены 👌'));
      return;
    }
    waiting.forEach((t, i) => {
      const arrived = t.scanned_at || t.served_at;
      const waitMin = arrived ? elapsedMin(arrived) : 0;
      const guestNames = t.guests.map(g => g.guest.nickname).join(', ');
      const row = HL.h('div', {
        class: 'queue-item' + (waitMin >= 10 ? ' urgent' : ''),
        onClick: () => {
          const table = floorTables.find(ft => ft.table_number === t.table_number);
          openTableModal(t, table || { table_number: t.table_number, is_game: t.is_game });
        },
      }, [
        HL.h('div', { class: 'queue-num' }, String(i + 1)),
        HL.h('div', { class: 'queue-body' }, [
          HL.h('div', { class: 'queue-table' }, 'Стол №' + t.table_number
            + (t.guests.length > 1 ? ' · 👥' + t.guests.length : '')),
          HL.h('div', { class: 'queue-guest' }, guestNames),
        ]),
        HL.h('div', { class: 'queue-wait' + (waitMin >= 10 ? ' urgent' : '') },
          arrived ? fmtElapsed(arrived) : '—'),
      ]);
      list.appendChild(row);
    });
  }
  function renderFloor() {
    const floor = HL.el('#floor');
    floor.innerHTML = '';

    if (floorBar && floorBar.enabled) floor.appendChild(makeBarEl(floorBar));

    if (!floorTables.length) {
      floor.appendChild(HL.h('div', { class: 'muted center', style: { padding: '40px' } },
        'Схема зала не настроена. Попросите администратора расставить столы.'));
      return;
    }

    for (const t of floorTables) {
      const item = boardMap.get(t.table_number); // теперь это СТОЛ с массивом guests
      const cls = ['tbl'];
      const attrs = {};
      if (t.is_game) cls.push('game');
      if (!item) cls.push('free');
      else if (!item.has_mix) cls.push('waiting');
      else {
        cls.push('active');
        attrs['data-served'] = item.served_at;
        attrs['data-last'] = item.last_served_at || item.served_at;
      }

      const guestCount = item ? item.guests.length : 0;
      // Подпись стола: имя (если один гость) или «N гостей»
      let nameLabel;
      if (!item) nameLabel = HL.h('div', { class: 'tbl-name dim' }, t.label || 'свободен');
      else if (guestCount === 1) nameLabel = HL.h('div', { class: 'tbl-name' }, item.guests[0].guest.nickname);
      else nameLabel = HL.h('div', { class: 'tbl-name' }, guestCount + ' гостей');

      const el = HL.h('div', Object.assign({
        class: cls.join(' '),
        style: { left: t.pos_x + '%', top: t.pos_y + '%' },
      }, attrs), [
        HL.h('div', { class: 'tbl-num' }, String(t.table_number)),
        nameLabel,
        item && item.has_mix
          ? HL.h('div', { class: 'tbl-timer' }, fmtElapsed(item.served_at))
          : (item ? HL.h('div', { class: 'tbl-timer wait' }, 'ждёт') : null),
        t.is_game ? HL.h('div', { class: 'tbl-badge' }, '🎮') : null,
        (guestCount > 1) ? HL.h('div', { class: 'tbl-guests' }, '👥' + guestCount) : null,
        (item && item.hookah_count > guestCount)
          ? HL.h('div', { class: 'tbl-count' }, '×' + item.hookah_count) : null,
      ]);
      el.onclick = () => {
        if (!item) return HL.toast('Стол свободен');
        openTableModal(item, t);
      };
      floor.appendChild(el);
    }
  }

  /** Барная стойка — прямоугольник вдоль выбранной стороны зала. */
  function makeBarEl(bar) {
    const len = Math.max(10, Math.min(100, Number(bar.length) || 80));
    const th = Math.max(4, Math.min(25, Number(bar.thickness) || 9));
    const st = { position: 'absolute' };
    if (bar.side === 'top' || bar.side === 'bottom') {
      st.left = ((100 - len) / 2) + '%';
      st.width = len + '%';
      st.height = th + '%';
      st[bar.side] = '0';
    } else {
      st.top = ((100 - len) / 2) + '%';
      st.height = len + '%';
      st.width = th + '%';
      st[bar.side] = '0';
    }
    const vertical = bar.side === 'left' || bar.side === 'right';
    return HL.h('div', { class: 'floor-bar' + (vertical ? ' vertical' : ''), style: st }, [
      HL.h('span', {}, bar.label || 'БАР'),
    ]);
  }

  // ==========================================================================
  // ЕДИНАЯ МОДАЛКА СТОЛА: гости + быстрый ввод микса кнопками брендов
  // ==========================================================================
  async function openTableModal(item, table) {
    const back = HL.h('div', { class: 'modal-back show' });
    const tableNum = item.table_number;
    const isGame = table.is_game;

    // --- Состояние микса ---
    // items: [{brand, name, percent}] — собираем строкой, % ставится авто.
    const state = { items: [] };

    // --- Блок гостей за столом ---
    const guestsBox = HL.h('div', { class: 'tm-guests' });
    function renderGuests() {
      guestsBox.innerHTML = '';
      guestsBox.appendChild(HL.h('div', { class: 'tm-guests-head' },
        `👥 За столом: ${item.guests.length}`));
      for (const g of item.guests) {
        guestsBox.appendChild(HL.h('div', { class: 'tm-guest-chip' }, [
          HL.h('span', {}, g.guest.nickname),
          g.guest.internal_name ? HL.h('span', { class: 'dim' }, ' · ' + g.guest.internal_name) : null,
          g.has_mix ? HL.h('span', { class: 'tm-guest-ok' }, ' ✓') : null,
          HL.h('button', {
            class: 'tm-hist-btn', type: 'button',
            title: 'История этого гостя',
            onClick: (e) => { e.stopPropagation(); openGuestHistory(g.guest.id, g.guest.nickname); },
          }, '📖 история'),
        ]));
      }
    }
    renderGuests();

    // --- Строка микса ---
    const mixLine = HL.h('div', { class: 'mix-line' });
    function renderMixLine() {
      mixLine.innerHTML = '';
      if (!state.items.length) {
        mixLine.appendChild(HL.h('span', { class: 'mix-line-empty' },
          'Микс пуст — выберите бренд, впишите вкус и %'));
        return;
      }
      const total = state.items.reduce((a, b) => a + (Number(b.percent) || 0), 0);
      state.items.forEach((it, idx) => {
        mixLine.appendChild(HL.h('span', { class: 'mix-chip' }, [
          HL.h('b', {}, (it.percent ? it.percent + '% ' : '')),
          HL.h('span', {}, it.brand + ' ' + (it.name || '…')),
          HL.h('button', {
            class: 'mix-chip-x', type: 'button',
            onClick: () => { state.items.splice(idx, 1); renderMixLine(); },
          }, '×'),
        ]));
      });
      mixLine.appendChild(HL.h('span', {
        class: 'mix-total ' + (total === 100 ? 'ok' : 'warn'),
      }, ' = ' + total + '%'));
    }
    renderMixLine();

    // --- Кнопки брендов ---
    const brandRow = HL.h('div', { class: 'brand-btns' });
    const featured = (brandsData.featured && brandsData.featured.length)
      ? brandsData.featured : brandsData.all.slice(0, 5);
    for (const b of featured) {
      const isHi = brandsData.highlight && b === brandsData.highlight;
      brandRow.appendChild(HL.h('button', {
        class: 'brand-btn' + (isHi ? ' highlight' : ''), type: 'button',
        onClick: () => addBrandToMix(b),
      }, b));
    }
    // Кнопка «ещё» — полный список брендов
    if (brandsData.all.length > featured.length) {
      brandRow.appendChild(HL.h('button', {
        class: 'brand-btn more', type: 'button',
        onClick: () => {
          const sel = HL.h('select', { class: 'input' });
          sel.appendChild(HL.h('option', { value: '' }, '— бренд —'));
          for (const b of brandsData.all) sel.appendChild(HL.h('option', { value: b }, b));
          sel.onchange = () => { if (sel.value) addBrandToMix(sel.value); };
          const back2 = HL.h('div', { class: 'modal-back show' });
          back2.appendChild(HL.h('div', { class: 'modal', style: { maxWidth: '360px' } }, [
            HL.h('h3', { style: { marginTop: 0 } }, 'Все бренды'),
            sel,
            HL.h('button', { class: 'btn ghost full', type: 'button', style: { marginTop: '10px' },
              onClick: () => back2.remove() }, 'Закрыть'),
          ]));
          document.body.appendChild(back2);
        },
      }, '···'));
    }

    // Единое поле: вкус и % в одну строку. «Виноград 60» → вкус=Виноград, %=60.
    // Буквы = вкус, цифры = процент. Знак % ставится системой.
    const nameInp = HL.h('input', {
      class: 'input', type: 'text', placeholder: 'Вкус и % (напр. Виноград 60)',
      style: { flex: 1 },
    });

    let pendingBrand = null;
    const pendingLabel = HL.h('span', { class: 'pending-brand' }, '');

    function addBrandToMix(brand) {
      pendingBrand = brand;
      pendingLabel.textContent = brand;
      nameInp.focus();
    }

    // Разбираем строку «Виноград 60» или «Двойное яблоко 50%» на вкус и процент.
    function parseFlavorPercent(raw) {
      const s = String(raw).trim();
      // все цифры в конце строки (возможно со знаком %) — это процент
      const m = s.match(/(\d{1,3})\s*%?\s*$/);
      let percent = 0, name = s;
      if (m) {
        percent = parseInt(m[1], 10);
        name = s.slice(0, m.index).trim();
      }
      return { name, percent };
    }

    function commitCurrent() {
      if (!pendingBrand) { HL.err('Сначала выберите бренд кнопкой'); return false; }
      const { name, percent } = parseFlavorPercent(nameInp.value);
      if (!name) { HL.err('Впишите вкус'); return false; }
      if (percent <= 0 || percent > 100) { HL.err('Укажите % в конце (напр. «Виноград 60»)'); return false; }
      state.items.push({ brand: pendingBrand, name, percent });
      pendingBrand = null; pendingLabel.textContent = '';
      nameInp.value = '';
      renderMixLine();
      nameInp.focus();
      return true;
    }

    const addBtn = HL.h('button', {
      class: 'btn small', type: 'button', onClick: () => commitCurrent(),
    }, 'в микс');
    nameInp.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); commitCurrent(); } });

    // --- Действия ---
    const alreadyServed = item.has_mix;

    async function submitMix(mode) {
      // Доедаем незакоммиченную позицию, если мастер забыл нажать «в микс»
      if (pendingBrand && nameInp.value.trim()) commitCurrent();
      const items = state.items.filter(i => i.brand && i.name && i.percent > 0);
      if (!items.length) return HL.err('Микс пуст');
      const sum = items.reduce((a, b) => a + Number(b.percent), 0);
      if (sum !== 100) return HL.err('Сумма должна быть 100%, сейчас ' + sum);
      try {
        const r = await HL.api(`/api/staff/tables/${tableNum}/mix`, {
          method: 'POST', body: { mode, mix: items },
        });
        HL.ok((mode === 'add' ? 'Кальян добавлен' : 'Микс записан') + ` (${r.guests} гост.)`);
        back.remove(); loadBoard();
      } catch (e) { HL.err(e.message); }
    }

    // --- Блок ввода микса (бренды + строка + запись). По умолчанию:
    //     новый стол — раскрыт; стол с миксом — свёрнут (открывается кнопкой). ---
    const mixInputBlock = HL.h('div', { class: 'tm-mix-block' }, [
      HL.h('div', { class: 'tm-label' }, 'Микс (пишется всем гостям стола):'),
      mixLine,
      brandRow,
      HL.h('div', { class: 'mix-input-row' }, [pendingLabel, nameInp, addBtn]),
      // Кнопка записи — ВНИЗУ блока ввода, крупная
      HL.h('div', { style: { marginTop: '14px' } }, [
        HL.h('button', {
          class: 'btn full big', type: 'button',
          onClick: () => submitMix(alreadyServed ? 'add' : 'first'),
        }, alreadyServed ? '＋ Добавить кальян всем' : '✓ Записать микс всем'),
      ]),
    ]);
    if (alreadyServed) mixInputBlock.style.display = 'none';

    // Кнопка, открывающая ввод микса на уже обслуженном столе
    const toggleMixBtn = alreadyServed ? HL.h('button', {
      class: 'btn full', type: 'button', style: { marginTop: '10px' },
      onClick: () => {
        const open = mixInputBlock.style.display !== 'none';
        mixInputBlock.style.display = open ? 'none' : 'block';
        toggleMixBtn.textContent = open ? '➕ / ✏️ Добавить или изменить микс' : '▲ Свернуть ввод микса';
      },
    }, '➕ / ✏️ Добавить или изменить микс') : null;

    // Кнопка «исправить уже записанный микс» (открывает отдельный интерфейс правки)
    const editMixBtn = alreadyServed ? HL.h('button', {
      class: 'btn ghost full', type: 'button', style: { marginTop: '8px' },
      onClick: () => { back.remove(); openEditMixes(item, table); },
    }, '✏️ Исправить уже записанный микс') : null;

    // --- Нижний блок опасных действий (визуально отделён, чтобы не нажать зря) ---
    const dangerActions = HL.h('div', { class: 'tm-danger' }, [
      HL.h('div', { class: 'tm-danger-sep' }),
      HL.h('button', {
        class: 'btn success full', type: 'button',
        onClick: async () => {
          if (!confirm(`Закрыть стол №${tableNum}? Все гости уйдут.`)) return;
          try {
            const r = await HL.api(`/api/staff/tables/${tableNum}/close`, { method: 'POST' });
            HL.ok(`Стол закрыт (${r.closed} гост.)`);
            back.remove(); loadBoard();
          } catch (e) { HL.err(e.message); }
        },
      }, '✓ Столик ушёл (все)'),
      HL.h('button', {
        class: 'btn ghost full', type: 'button', style: { marginTop: '8px', color: '#f87171' },
        onClick: () => { back.remove(); flagFraudTable(item); },
      }, '⚠️ Ошибка — гостей нет в зале'),
    ]);

    // --- Инфо о времени/длительности (для обслуженного стола показываем крупно) ---
    const arrivedAt = item.scanned_at || item.served_at;
    const infoBox = HL.h('div', { class: 'tm-info' }, [
      arrivedAt ? HL.h('div', { class: 'tm-info-row' }, [
        HL.h('span', { class: 'tm-info-label' }, '🕐 Пришёл:'),
        HL.h('span', { class: 'tm-info-val' },
          HL.fmtTimeOnlyInTz(arrivedAt) + ' · ' + HL.fmtDateShort(arrivedAt)),
      ]) : null,
      item.served_at ? HL.h('div', { class: 'tm-info-row' }, [
        HL.h('span', { class: 'tm-info-label' }, '⏱ Сидит:'),
        HL.h('span', { class: 'tm-info-val strong' }, fmtElapsed(item.served_at)),
      ]) : null,
      (isGame && item.served_at) ? (() => {
        const mins = elapsedMin(item.last_served_at || item.served_at);
        const left = Math.max(0, gameLimitMin - mins);
        return HL.h('div', { class: 'tm-info-row' }, [
          HL.h('span', { class: 'tm-info-label' }, '🎮 Лимит:'),
          HL.h('span', { class: 'tm-info-val ' + (left <= 10 ? 'warn' : '') }, 'осталось ' + left + ' мин'),
        ]);
      })() : null,
    ]);

    back.appendChild(HL.h('div', { class: 'modal tm-modal' }, [
      HL.h('div', { class: 'row between' }, [
        HL.h('h2', { style: { margin: 0 } }, `Стол №${tableNum}` + (isGame ? ' 🎮' : '')),
        HL.h('button', { class: 'btn ghost small', type: 'button', onClick: () => back.remove() }, '×'),
      ]),
      alreadyServed ? infoBox : null,
      guestsBox,
      toggleMixBtn,
      editMixBtn,
      mixInputBlock,
      dangerActions,
    ]));
    document.body.appendChild(back);
  }

  /** Поле процента: показываем цифры со знаком %, храним чистое число. */
  /**
   * История конкретного гостя — список визитов (Стол · дата),
   * тап по строке раскрывает подробности (кальяны с временем и мастером).
   */
  async function openGuestHistory(guestId, nickname) {
    const back = HL.h('div', { class: 'modal-back show' });
    const listBox = HL.h('div', { style: { maxHeight: '60vh', overflowY: 'auto' } },
      HL.h('div', { class: 'muted center', style: { padding: '20px' } }, 'Загрузка…'));
    back.appendChild(HL.h('div', { class: 'modal', style: { maxWidth: '520px' } }, [
      HL.h('div', { class: 'row between' }, [
        HL.h('h2', { style: { margin: 0 } }, '📖 История: ' + (nickname || 'гость')),
        HL.h('button', { class: 'btn ghost small', type: 'button', onClick: () => back.remove() }, '×'),
      ]),
      listBox,
    ]));
    document.body.appendChild(back);

    let g;
    try { g = await HL.api('/api/staff/guests/' + guestId); }
    catch (e) { listBox.innerHTML = '<div class="muted">' + e.message + '</div>'; return; }

    listBox.innerHTML = '';
    if (!g.visits.length) {
      listBox.appendChild(HL.h('div', { class: 'muted center', style: { padding: '20px' } },
        'У гостя пока нет посещений.'));
      return;
    }
    for (const v of g.visits) {
      const row = HL.h('div', { class: 'hist-row' });
      const head = HL.h('div', { class: 'hist-head' }, [
        HL.h('span', { class: 'hist-table' }, '№' + (v.table_number ?? '—')),
        HL.h('span', { class: 'hist-name' }, HL.fmtDateShort(v.visit_date)),
        v.hookah_count > 1 ? HL.h('span', { class: 'badge accent small' }, '×' + v.hookah_count) : null,
        v.rating ? HL.h('span', { class: 'badge warn small' }, '★' + v.rating) : null,
        HL.h('span', { class: 'hist-time' }, HL.fmtTimeOnlyInTz(v.served_at || v.scanned_at || v.visit_date)),
        HL.h('span', { class: 'hist-caret' }, '▾'),
      ]);
      const details = HL.h('div', { class: 'hist-details', style: { display: 'none' } });
      const hookahs = (v.hookahs && v.hookahs.length)
        ? v.hookahs : (v.mix && v.mix.length ? [{ mix: v.mix, served_at: v.served_at, staff_name: v.staff_name }] : []);
      if (!hookahs.length) {
        details.appendChild(HL.h('div', { class: 'dim' }, '— микс не записан —'));
      } else {
        hookahs.forEach((h, i) => {
          const mixTxt = h.mix.map(p => `${p.percent}% ${p.name}`).join(' + ');
          details.appendChild(HL.h('div', { class: 'hist-hookah' }, [
            HL.h('b', {}, '№' + (i + 1) + ': '),
            HL.h('span', {}, mixTxt || '—'),
            h.staff_name ? HL.h('span', { class: 'dim', style: { fontSize: '11px' } },
              '  · ' + h.staff_name) : null,
          ]));
        });
      }
      if (v.comment) details.appendChild(HL.h('div', { class: 'hist-comment' }, '💬 ' + v.comment));
      head.onclick = () => {
        const open = details.style.display !== 'none';
        details.style.display = open ? 'none' : 'block';
        head.querySelector('.hist-caret').textContent = open ? '▾' : '▴';
      };
      row.appendChild(head); row.appendChild(details);
      listBox.appendChild(row);
    }
  }

  /**
   * Исправление уже записанных кальянов за столом. Показываем каждого гостя и
   * его кальяны; у каждого — поле для новой строки микса (бренд вкус %, вкус %).
   * Сохраняется через PATCH /hookahs/:hid.
   */
  async function openEditMixes(item, table) {
    const back = HL.h('div', { class: 'modal-back show' });
    const box = HL.h('div', { style: { maxHeight: '62vh', overflowY: 'auto' } },
      HL.h('div', { class: 'muted center', style: { padding: '20px' } }, 'Загрузка…'));
    back.appendChild(HL.h('div', { class: 'modal', style: { maxWidth: '540px' } }, [
      HL.h('div', { class: 'row between' }, [
        HL.h('h2', { style: { margin: 0 } }, '✏️ Исправить микс · Стол №' + item.table_number),
        HL.h('button', { class: 'btn ghost small', type: 'button', onClick: () => back.remove() }, '×'),
      ]),
      HL.h('p', { class: 'muted', style: { fontSize: '12px', marginTop: 0 } },
        'Формат строки: «Бренд Вкус 60, Бренд2 Вкус2 40». Сумма процентов = 100.'),
      box,
      HL.h('button', {
        class: 'btn ghost full', type: 'button', style: { marginTop: '10px' },
        onClick: () => { back.remove(); openTableModal(item, table); },
      }, '← Назад к столу'),
    ]));
    document.body.appendChild(back);

    // Собираем кальяны всех гостей стола
    const rows = [];
    for (const g of item.guests) {
      try {
        const gd = await HL.api('/api/staff/guests/' + g.guest.id);
        const visit = gd.visits.find(v => v.id === g.visit_id);
        if (visit && visit.hookahs) {
          visit.hookahs.forEach((h, i) => rows.push({ guest: g.guest.nickname, idx: i + 1, hookah: h }));
        }
      } catch {}
    }
    box.innerHTML = '';
    if (!rows.length) {
      box.appendChild(HL.h('div', { class: 'muted center', style: { padding: '20px' } },
        'Записанных кальянов нет.'));
      return;
    }
    for (const r of rows) {
      const current = r.hookah.mix.map(p => `${p.brand} ${p.name} ${p.percent}`).join(', ');
      const inp = HL.h('input', { class: 'input', type: 'text', value: current, style: { flex: 1 } });
      box.appendChild(HL.h('div', { class: 'card compact', style: { marginBottom: '8px' } }, [
        HL.h('div', { style: { fontSize: '13px', fontWeight: 700, marginBottom: '4px' } },
          r.guest + ' · кальян №' + r.idx),
        HL.h('div', { class: 'row', style: { gap: '6px' } }, [
          inp,
          HL.h('button', {
            class: 'btn small', type: 'button',
            onClick: async () => {
              const mix = parseMixString(inp.value);
              if (!mix) return HL.err('Формат: «Бренд Вкус 60, Бренд2 Вкус2 40»');
              const sum = mix.reduce((a, b) => a + b.percent, 0);
              if (sum !== 100) return HL.err('Сумма % должна быть 100, сейчас ' + sum);
              try {
                await HL.api('/api/staff/hookahs/' + r.hookah.id, { method: 'PATCH', body: { mix } });
                HL.ok('Микс исправлен');
                loadBoard();
              } catch (e) { HL.err(e.message); }
            },
          }, 'Сохранить'),
        ]),
      ]));
    }
  }

  /** Разбор строки «Бренд Вкус 60, Бренд2 Вкус2 40» в массив микса. */
  function parseMixString(str) {
    const parts = String(str).split(',').map(s => s.trim()).filter(Boolean);
    if (!parts.length) return null;
    const out = [];
    for (const p of parts) {
      const m = p.match(/^(.*?)\s+(\d{1,3})\s*%?$/);
      if (!m) return null;
      const words = m[1].trim().split(/\s+/);
      if (words.length < 2) return null; // нужен бренд + вкус
      const brand = words[0];
      const name = words.slice(1).join(' ');
      const percent = parseInt(m[2], 10);
      if (!brand || !name || percent <= 0 || percent > 100) return null;
      out.push({ brand, name, percent });
    }
    return out;
  }

  function autoPercent(input) {
    input.addEventListener('input', () => {
      const digits = input.value.replace(/\D/g, '').slice(0, 3);
      let n = parseInt(digits, 10);
      if (isNaN(n)) { input.value = ''; return; }
      if (n > 100) n = 100;
      input.value = n + '%';
      // каретку ставим перед знаком %
      const pos = String(n).length;
      requestAnimationFrame(() => { try { input.setSelectionRange(pos, pos); } catch (_) {} });
    });
    input.addEventListener('focus', () => {
      if (!input.value) return;
      const pos = input.value.replace('%', '').length;
      requestAnimationFrame(() => { try { input.setSelectionRange(pos, pos); } catch (_) {} });
    });
  }

  /** Отметить «ошибка» для всех гостей стола. */
  function flagFraudTable(item) {
    const back = HL.h('div', { class: 'modal-back show' });
    const noteInp = HL.h('textarea', {
      class: 'input', placeholder: 'Комментарий (необязательно)',
      style: { minHeight: '56px', marginTop: '10px' }, maxlength: 300,
    });
    back.appendChild(HL.h('div', { class: 'modal', style: { maxWidth: '440px' } }, [
      HL.h('div', { class: 'row between' }, [
        HL.h('h2', { style: { margin: 0, color: '#f87171' } }, '⚠️ Отметить ошибку'),
        HL.h('button', { class: 'btn ghost small', type: 'button', onClick: () => back.remove() }, '×'),
      ]),
      HL.h('p', { class: 'muted', style: { fontSize: '13px' } },
        `Стол №${item.table_number}. Отметит всех гостей стола как отсутствующих и закроет стол. `
        + 'Данные попадут в журнал администратора.'),
      noteInp,
      HL.h('button', {
        class: 'btn full big', type: 'button', style: { marginTop: '12px', background: '#dc2626' },
        onClick: async () => {
          try {
            // По каждому visit отправляем flag-fraud
            for (const g of item.guests) {
              await HL.api(`/api/staff/visits/${g.visit_id}/flag-fraud`, {
                method: 'POST', body: { note: noteInp.value.trim() },
              });
            }
            HL.ok('Отмечено как ошибка и записано');
            back.remove(); loadBoard();
          } catch (e) { HL.err(e.message); }
        },
      }, 'Подтвердить'),
      HL.h('button', { class: 'btn ghost full', type: 'button', style: { marginTop: '8px' },
        onClick: () => back.remove() }, 'Отмена'),
    ]));
    document.body.appendChild(back);
  }

  // ---------- История ----------
  function setupHistory() {
    const d = HL.el('#hist-date');
    const tz = HL.settings.timezone || 'Asia/Vladivostok';
    d.value = new Intl.DateTimeFormat('en-CA', {
      timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit',
    }).format(new Date());
    d.onchange = loadHistory;
    loadHistory();
  }

  async function loadHistory() {
    const box = HL.el('#hist-list');
    box.innerHTML = '<div class="muted center" style="padding:20px">Загрузка…</div>';
    let data;
    try { data = await HL.api('/api/staff/history?date=' + encodeURIComponent(HL.el('#hist-date').value)); }
    catch (e) { box.innerHTML = '<div class="muted">' + e.message + '</div>'; return; }

    const served = data.items.filter(i => i.mix.length);
    HL.el('#hist-summary').textContent = `${data.items.length} гостей · ${served.length} кальянов`;

    box.innerHTML = '';
    if (!data.items.length) {
      box.appendChild(HL.h('div', { class: 'muted center', style: { padding: '30px' } },
        'В этот день посещений не было.'));
      return;
    }

    // Компактный список: Стол · имя · время. Тап — раскрывает подробности.
    for (const it of data.items) {
      const row = HL.h('div', { class: 'hist-row' });
      const head = HL.h('div', { class: 'hist-head' }, [
        HL.h('span', { class: 'hist-table' }, '№' + (it.table_number ?? '—')),
        HL.h('span', { class: 'hist-name' }, it.guest.nickname),
        it.hookah_count > 1 ? HL.h('span', { class: 'badge accent small' }, '×' + it.hookah_count) : null,
        it.rating ? HL.h('span', { class: 'badge warn small' }, '★' + it.rating) : null,
        HL.h('span', { class: 'hist-time' }, HL.fmtTimeOnlyInTz(it.served_at || it.scanned_at)),
        HL.h('span', { class: 'hist-caret' }, '▾'),
      ]);
      const details = HL.h('div', { class: 'hist-details', style: { display: 'none' } });
      let loaded = false;
      head.onclick = async () => {
        const open = details.style.display !== 'none';
        details.style.display = open ? 'none' : 'block';
        head.querySelector('.hist-caret').textContent = open ? '▾' : '▴';
        if (!open && !loaded) {
          loaded = true;
          details.innerHTML = '<div class="muted" style="padding:6px">Загрузка…</div>';
          try {
            const g = await HL.api('/api/staff/guests/' + it.guest.id);
            const visit = g.visits.find(v => v.id === it.visit_id) || g.visits[0];
            details.innerHTML = '';
            details.appendChild(HL.h('div', { class: 'dim', style: { fontSize: '12px', marginBottom: '4px' } },
              HL.fmtTimeOnlyInTz(it.served_at || it.scanned_at)
              + (it.closed_at ? ' – ' + HL.fmtTimeOnlyInTz(it.closed_at) : ' · сейчас')
              + (it.duration_min != null ? ` (${it.duration_min} мин)` : '')
              + (it.staff_name ? ' · мастер: ' + it.staff_name : '')));
            const hookahs = (visit && visit.hookahs && visit.hookahs.length)
              ? visit.hookahs
              : (it.mix.length ? [{ mix: it.mix, served_at: it.served_at, staff_name: it.staff_name }] : []);
            if (!hookahs.length) {
              details.appendChild(HL.h('div', { class: 'dim' }, '— микс не записан —'));
            } else {
              hookahs.forEach((h, i) => {
                const mixTxt = h.mix.map(p => `${p.percent}% ${p.name}`).join(' + ');
                details.appendChild(HL.h('div', { class: 'hist-hookah' }, [
                  HL.h('b', {}, '№' + (i + 1) + ': '),
                  HL.h('span', {}, mixTxt || '—'),
                  h.served_at ? HL.h('span', { class: 'dim', style: { fontSize: '11px' } },
                    '  ' + HL.fmtTimeOnlyInTz(h.served_at)) : null,
                ]));
              });
            }
            if (it.comment) {
              details.appendChild(HL.h('div', { class: 'hist-comment' }, '💬 ' + it.comment));
            }
          } catch (e) {
            details.innerHTML = '<div class="muted">' + e.message + '</div>';
          }
        }
      };
      row.appendChild(head);
      row.appendChild(details);
      box.appendChild(row);
    }
  }

  // ---------- Гости ----------
  function setupSearch() {
    let t;
    HL.el('#guest-search').oninput = (e) => {
      clearTimeout(t);
      t = setTimeout(() => loadGuests(e.target.value.trim()), 250);
    };
  }

  async function loadGuests(q) {
    const list = HL.el('#guests-list');
    list.innerHTML = '';
    let guests;
    try { guests = await HL.api('/api/staff/guests?q=' + encodeURIComponent(q)); }
    catch (e) { HL.err(e.message); return; }
    if (!guests.length) {
      list.appendChild(HL.h('div', { class: 'muted center', style: { gridColumn: '1/-1' } }, 'Не найдено.'));
      return;
    }
    for (const g of guests) {
      const c = HL.h('div', { class: 'card compact', style: { cursor: 'pointer' } }, [
        HL.h('div', { class: 'row between' }, [
          HL.h('div', { style: { minWidth: 0 } }, [
            HL.h('div', { style: { fontWeight: 700 } }, g.nickname),
            HL.h('div', { class: 'dim', style: { fontSize: '12px' } }, g.phone),
          ]),
          HL.h('span', { class: 'badge accent small' }, String(g.visits_count)),
        ]),
      ]);
      c.onclick = () => openGuestCard(g.id);
      list.appendChild(c);
    }
  }

  async function openGuestCard(id) {
    let data;
    try { data = await HL.api('/api/staff/guests/' + id); }
    catch (e) { return HL.err(e.message); }
    HL.el('#work-view').classList.add('hidden');
    const v = HL.el('#guest-view');
    v.classList.remove('hidden');
    v.innerHTML = '';
    const g = data.guest;

    v.appendChild(HL.h('div', { class: 'card' }, [
      HL.h('div', { class: 'row between' }, [
        HL.h('div', {}, [
          HL.h('h1', { class: 'gradient-text', style: { margin: 0, fontSize: '22px' } }, g.nickname),
          HL.h('div', { class: 'dim', style: { fontSize: '13px' } }, g.phone),
        ]),
        HL.h('button', {
          class: 'btn ghost small',
          onClick: () => {
            v.classList.add('hidden');
            HL.el('#work-view').classList.remove('hidden');
          },
        }, '← Назад'),
      ]),
      HL.h('div', { class: 'field', style: { marginTop: '12px', marginBottom: 0 } }, [
        HL.h('label', {}, 'Внутреннее имя (только для персонала)'),
        (() => {
          const i = HL.h('input', { class: 'input', type: 'text' });
          i.value = g.internal_name || '';
          let t;
          i.oninput = () => {
            clearTimeout(t);
            t = setTimeout(() => HL.api(`/api/staff/guests/${id}/internal-name`, {
              method: 'PATCH', body: { internal_name: i.value },
            }).catch(e => HL.err(e.message)), 600);
          };
          return i;
        })(),
      ]),
    ]));

    for (const visit of data.visits) {
      const mixTxt = visit.mix.length
        ? visit.mix.map(p => `${p.percent}% ${p.brand} ${p.name}`).join(' + ')
        : '—';
      v.appendChild(HL.h('div', { class: 'card compact' }, [
        HL.h('div', { class: 'row between' }, [
          HL.h('div', { class: 'dim', style: { fontSize: '12px' } },
            HL.fmtDateTimeInTz(visit.visit_date)
            + (visit.table_number ? ' · Стол №' + visit.table_number : '')),
          visit.rating ? HL.h('span', { class: 'badge warn small' }, '★' + visit.rating) : null,
        ]),
        HL.h('div', { style: { fontSize: '13px', marginTop: '4px' } }, mixTxt),
        visit.staff_name ? HL.h('div', { class: 'dim', style: { fontSize: '11px' } },
          'мастер: ' + visit.staff_name) : null,
        visit.comment ? HL.h('div', {
          class: 'dim', style: { fontSize: '12px', marginTop: '4px', fontStyle: 'italic' },
        }, '«' + visit.comment + '»') : null,
      ]));
    }
  }

  // ---------- Помощь ----------
  function showHelp() {
    const back = HL.h('div', { class: 'modal-back show' });
    back.appendChild(HL.h('div', { class: 'modal', style: { maxWidth: '540px' } }, [
      HL.h('div', { class: 'row between' }, [
        HL.h('h2', { class: 'gradient-text', style: { margin: 0 } }, 'Как работать с панелью'),
        HL.h('button', { class: 'btn ghost small', type: 'button', onClick: () => back.remove() }, '×'),
      ]),
      HL.h('div', { class: 'help-body' }, [
        HL.h('h3', {}, '🗺 Вкладка «Зал»'),
        HL.h('p', {}, 'Схема столов вашего зала. Цвет показывает состояние:'),
        HL.h('ul', {}, [
          HL.h('li', {}, [HL.h('b', { style: { color: '#f87171' } }, 'Красный мигает'), ' — гость сел и отсканировал QR. Он ждёт вас. Нажмите на стол, чтобы записать микс.']),
          HL.h('li', {}, [HL.h('b', { style: { color: '#34d399' } }, 'Зелёный'), ' — микс записан, идёт таймер. Видно, сколько времени гость курит.']),
          HL.h('li', {}, [HL.h('b', { class: 'dim' }, 'Серый'), ' — стол свободен.']),
          HL.h('li', {}, [HL.h('b', {}, '🎮 Игровой стол'), ' — лимит ' + gameLimitMin + ' минут. Когда время выходит, стол загорается оранжевым: нужно либо заменить кальян, либо гость уходит.']),
        ]),
        HL.h('h3', {}, '💨 Как записать микс'),
        HL.h('ol', {}, [
          HL.h('li', {}, 'Нажмите на красный (мигающий) стол.'),
          HL.h('li', {}, 'Выберите бренд из списка, впишите вкус, укажите процент. Кнопки 5% / 10% / 25% / 50% / 70% — быстрая подстановка.'),
          HL.h('li', {}, '«+ вкус» добавит ещё позицию. «Поровну» разделит проценты автоматически.'),
          HL.h('li', {}, 'Сумма процентов должна быть ровно 100%.'),
          HL.h('li', {}, 'Нажмите «✓ Записать микс». Стол станет зелёным, таймер пойдёт.'),
        ]),
        HL.h('h3', {}, '↻ Гость хочет «как в прошлый раз»'),
        HL.h('p', {}, 'В окне ввода нажмите «📖 История гостя» — увидите его прошлые миксы с датами и оценками. Кнопка ↻ рядом с любым миксом подставит его состав в форму. Останется нажать «Записать».'),
        HL.h('h3', {}, '➕ Гость просит ещё один кальян'),
        HL.h('p', {}, 'Нажмите на зелёный стол → «+ Добавить кальян». Запишется отдельно, со своим временем подачи. На столе появится ×2. В истории будут видны оба кальяна и время каждого.'),

        HL.h('h3', {}, '🚫 Один гость — один стол'),
        HL.h('p', {}, 'Если гость пересел и отсканировал другой QR, прошлый стол закроется автоматически. Один и тот же гость не может числиться за двумя столами.'),

        HL.h('h3', {}, '✓ Гость уходит'),
        HL.h('p', {}, 'Нажмите на зелёный стол → «✓ Столик ушёл». Стол освободится, длительность сессии сохранится.'),
        HL.h('h3', {}, '📖 Вкладка «История»'),
        HL.h('p', {}, 'Все гости за выбранный день: когда сидели, какой был микс, сколько времени, кто обслуживал, какая оценка. Можно листать по датам.'),
        HL.h('h3', {}, '👥 Вкладка «Гости»'),
        HL.h('p', {}, 'Поиск по всей базе. Открыв гостя, увидите его полную историю и сможете задать «внутреннее имя» — заметку, которую видит только персонал.'),
        HL.h('h3', {}, '❗ Важно'),
        HL.h('ul', {}, [
          HL.h('li', {}, 'База гостей общая у всех мастеров — историю видят все.'),
          HL.h('li', {}, 'Все ваши действия записываются на ваше имя.'),
          HL.h('li', {}, 'Гость НЕ видит, кто делал ему кальян. Это видно только персоналу и админу.'),
        ]),
      ]),
      HL.h('button', {
        class: 'btn full', type: 'button', style: { marginTop: '12px' },
        onClick: () => back.remove(),
      }, 'Понятно'),
    ]));
    document.body.appendChild(back);
  }
})();
