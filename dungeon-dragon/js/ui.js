/**
 * 소드 앤 포커 (클래식 던전 에디션) — 모바일 UI & 마을/전투 렌더러
 */
(function (root) {
  'use strict';

  const { Poker, Data, Audio, GameEngine } = root.SNP;
  const {
    PHASES,
    WEAPONS,
    SHIELDS,
    SPELLS,
    DUNGEON_FLOORS,
    INN_REST_COST,
    HP_UP_COST,
    HP_UP_AMOUNT,
    getMonsterById,
    getWeaponLineDamage,
  } = Data;

  const engine = new GameEngine();

  const els = {
    stagePill: document.getElementById('stage-pill'),
    deckPill: document.getElementById('deck-pill'),
    btnHelp: document.getElementById('btn-help'),
    btnMute: document.getElementById('btn-mute'),
    btnTown: document.getElementById('btn-town'),

    monsterPanel: document.getElementById('monster-panel'),
    monsterAvatar: document.getElementById('monster-avatar'),
    monsterName: document.getElementById('monster-name'),
    monsterStatus: document.getElementById('monster-status'),
    monsterAtk: document.getElementById('monster-atk'),
    monsterHpFill: document.getElementById('monster-hp-fill'),
    monsterHpText: document.getElementById('monster-hp-text'),
    statusBanner: document.getElementById('status-banner'),

    boardGrid: document.getElementById('board-grid'),
    lineBeamSvg: document.getElementById('line-beam-svg'),
    fxLayer: document.getElementById('fx-layer'),

    playerDock: document.getElementById('player-dock'),
    playerHpFill: document.getElementById('player-hp-fill'),
    playerHpText: document.getElementById('player-hp-text'),
    goldPill: document.getElementById('gold-pill'),
    shieldChip: document.getElementById('shield-chip'),
    playerStatus: document.getElementById('player-status'),
    weaponSlots: document.getElementById('weapon-slots'),
    magicSlots: document.getElementById('magic-slots'),
    confirmActionRow: document.getElementById('confirm-action-row'),
    btnUndo: document.getElementById('btn-undo'),
    btnConfirmAttack: document.getElementById('btn-confirm-attack'),
    handTray: document.getElementById('hand-tray'),

    overlayModal: document.getElementById('overlay-modal'),
    modalCard: document.getElementById('modal-card'),
    paytableOverlay: document.getElementById('paytable-overlay'),
    paytableTitle: document.getElementById('paytable-title'),
    paytableList: document.getElementById('paytable-list'),
    btnClosePaytable: document.getElementById('btn-close-paytable'),
  };

  let lastBoardKeys = Array.from({ length: 5 }, () => Array(5).fill(null));
  let activeTownTab = 'dungeon'; // 'dungeon' | 'weapons' | 'gear' | 'inn'

  const cellNodes = [];
  function initBoardDom() {
    els.boardGrid.innerHTML = '';
    for (let r = 0; r < 5; r++) {
      cellNodes[r] = [];
      for (let c = 0; c < 5; c++) {
        const cell = document.createElement('button');
        cell.type = 'button';
        cell.className = 'board-cell';
        cell.setAttribute('aria-label', `보드 ${r + 1}행 ${c + 1}열`);
        if (r >= 1 && r <= 3 && c >= 1 && c <= 3) cell.classList.add('center-zone');
        cell.addEventListener('click', () => engine.handleBoardCellTap(r, c));
        els.boardGrid.appendChild(cell);
        cellNodes[r][c] = cell;
      }
    }
  }

  function renderCardHtml(card, isJustPlaced) {
    const meta = Poker.SUIT_META[card.suit];
    const rankStr = Poker.formatRank(card.rank);
    const colorClass = meta.color === 'red' ? 'suit-red' : 'suit-black';
    return `
      <div class="playing-card ${colorClass}${isJustPlaced ? ' just-placed' : ''}">
        <div class="card-corner">
          <span class="card-rank">${rankStr}</span>
          <span class="card-mini-suit">${meta.symbol}</span>
        </div>
        <div class="card-center-suit">${meta.symbol}</div>
      </div>
    `;
  }

  function renderStatusHtml(st) {
    const out = [];
    if (st.poison > 0) out.push(`<span class="status-tag poison">독${st.poison}</span>`);
    if (st.burn > 0) out.push(`<span class="status-tag burn">화상${st.burn}</span>`);
    if (st.stun > 0) out.push(`<span class="status-tag stun">기절</span>`);
    return out.join('');
  }

  function cellCenterPct(idx) {
    return idx * 20 + 10;
  }

  function renderLineBeams(linesToDraw) {
    if (!linesToDraw || linesToDraw.length === 0) {
      els.lineBeamSvg.innerHTML = '';
      return;
    }
    els.lineBeamSvg.innerHTML = linesToDraw
      .map((item) => {
        const first = item.line.cells[0];
        const last = item.line.cells[4];
        return `<line class="beam-line ${item.variant}" x1="${cellCenterPct(first.c)}" y1="${cellCenterPct(first.r)}" x2="${cellCenterPct(last.c)}" y2="${cellCenterPct(last.r)}" />`;
      })
      .join('');
  }

  function spawnFloatingCallout(title, sub, variant) {
    const el = document.createElement('div');
    el.className = 'fx-callout ' + (variant || 'player');
    el.innerHTML = `<div class="fx-title">${title}</div>${sub ? `<div class="fx-sub">${sub}</div>` : ''}`;
    els.fxLayer.appendChild(el);
    setTimeout(() => el.remove(), 1200);
  }

  function spawnPopNumber(parentEl, text, variant) {
    const pop = document.createElement('div');
    pop.className = 'dmg-pop ' + variant;
    pop.textContent = text;
    parentEl.appendChild(pop);
    setTimeout(() => pop.remove(), 980);
  }

  function pulseClass(el, className, durationMs) {
    el.classList.remove(className);
    void el.offsetWidth;
    el.classList.add(className);
    setTimeout(() => el.classList.remove(className), durationMs || 450);
  }

  function renderPaytable(snap) {
    const weapon = snap.activeWeapon;
    els.paytableTitle.textContent = `${weapon.icon} ${weapon.nameKo} 족보 피해표`;
    els.paytableList.innerHTML = Poker.POKER_HAND_LIST.map((hand) => {
      const dmg = getWeaponLineDamage(weapon, hand);
      return `
        <div class="paytable-row">
          <span class="paytable-name">${hand.nameKo}</span>
          <span class="paytable-dmg">${dmg} 피해</span>
        </div>
      `;
    }).join('');
  }

  function renderTownTabBody(snap) {
    if (activeTownTab === 'dungeon') {
      return `
        <div class="item-list">
          ${DUNGEON_FLOORS.map((fl, idx) => {
            const unlocked = idx <= snap.maxUnlockedFloor;
            const monsterNames = fl.encounters.map((id) => getMonsterById(id).nameKo).join(' → ');
            return `
              <button type="button" class="item-card${idx === snap.maxUnlockedFloor ? ' active' : ''}" data-enter-floor="${idx}" ${!unlocked ? 'disabled' : ''}>
                <div class="item-icon">${unlocked ? '⚔️' : '🔒'}</div>
                <div class="item-body">
                  <div class="item-head">
                    <span>${fl.code} · ${fl.nameKo.split('·')[1].trim()}</span>
                    <span class="tag ${unlocked ? 'equipped' : 'locked'}">${unlocked ? '입장' : '잠김'}</span>
                  </div>
                  <div class="item-desc">${monsterNames}</div>
                </div>
              </button>
            `;
          }).join('')}
        </div>
      `;
    }

    if (activeTownTab === 'weapons') {
      return `
        <div class="section-label">무기 상점 &amp; 장착 (최대 3개 휴대 · 전투 중 실시간 스왑)</div>
        <div class="item-list">
          ${WEAPONS.map((w) => {
            const owned = snap.ownedWeapons.has(w.id);
            const equipped = snap.equippedWeapons.some((eq) => eq.id === w.id);
            const canClick = owned || snap.gold >= w.price;
            const badge = equipped
              ? `<span class="tag equipped">장착 중</span>`
              : owned
                ? `<span class="tag">보유 · 장착</span>`
                : `<span class="tag price">🪙 ${w.price}G</span>`;
            const hd = w.handDamages;
            return `
              <button type="button" class="item-card${equipped ? ' active' : ''}" data-town-weapon="${w.id}" ${!canClick ? 'disabled' : ''}>
                <div class="item-icon">${w.icon}</div>
                <div class="item-body">
                  <div class="item-head"><span>${w.nameKo}</span>${badge}</div>
                  <div class="item-desc">${w.desc}</div>
                  <div class="item-dmg">원페어 ${hd.ONE_PAIR} · 투페어 ${hd.TWO_PAIR} · 트리플 ${hd.THREE_OF_A_KIND} · 플러시 ${hd.FLUSH}</div>
                </div>
              </button>
            `;
          }).join('')}
        </div>
      `;
    }

    if (activeTownTab === 'gear') {
      return `
        <div class="item-list">
          <div class="section-label">🛡️ 방패 (1개 장착)</div>
          ${SHIELDS.map((s) => {
            const owned = snap.ownedShields.has(s.id);
            const equipped = snap.shieldId === s.id;
            const canClick = owned || snap.gold >= s.price;
            const badge = equipped
              ? `<span class="tag equipped">장착 중</span>`
              : owned
                ? `<span class="tag">보유 · 장착</span>`
                : `<span class="tag price">🪙 ${s.price}G</span>`;
            return `
              <button type="button" class="item-card${equipped ? ' active' : ''}" data-town-shield="${s.id}" ${!canClick ? 'disabled' : ''}>
                <div class="item-icon">${s.icon}</div>
                <div class="item-body">
                  <div class="item-head"><span>${s.nameKo}</span>${badge}</div>
                  <div class="item-desc">${s.desc}</div>
                </div>
              </button>
            `;
          }).join('')}
          <div class="section-label" style="margin-top:6px;">✨ 마법 세팅 (최대 2종 · 전투당 횟수 제한)</div>
          ${SPELLS.map((sp) => {
            const owned = snap.ownedSpells.has(sp.id);
            const equipped = snap.equippedSpells.some((eq) => eq.id === sp.id);
            const canClick = owned || snap.gold >= sp.price;
            const badge = equipped
              ? `<span class="tag equipped">장착 중</span>`
              : owned
                ? `<span class="tag">보유 · 장착</span>`
                : `<span class="tag price">🪙 ${sp.price}G</span>`;
            return `
              <button type="button" class="item-card${equipped ? ' active' : ''}" data-town-spell="${sp.id}" ${!canClick ? 'disabled' : ''}>
                <div class="item-icon">${sp.icon}</div>
                <div class="item-body">
                  <div class="item-head"><span>${sp.nameKo}</span>${badge}</div>
                  <div class="item-desc">${sp.desc}</div>
                </div>
              </button>
            `;
          }).join('')}
        </div>
      `;
    }

    const canRest = snap.playerHp < snap.playerMaxHp && snap.gold >= INN_REST_COST;
    const canHpUp = snap.gold >= HP_UP_COST;
    return `
      <div class="item-list">
        <button type="button" class="item-card" id="btn-town-inn" ${!canRest ? 'disabled' : ''}>
          <div class="item-icon">⛺</div>
          <div class="item-body">
            <div class="item-head"><span>여관 휴식 (HP 완전 회복)</span><span class="tag price">🪙 ${INN_REST_COST}G</span></div>
            <div class="item-desc">현재 체력(${snap.playerHp}/${snap.playerMaxHp})을 최대치까지 회복합니다.</div>
          </div>
        </button>
        <button type="button" class="item-card" id="btn-town-hpup" ${!canHpUp ? 'disabled' : ''}>
          <div class="item-icon">❤️</div>
          <div class="item-body">
            <div class="item-head"><span>체력 단련 (최대 HP +${HP_UP_AMOUNT})</span><span class="tag price">🪙 ${HP_UP_COST}G</span></div>
            <div class="item-desc">최대 체력을 영구적으로 ${HP_UP_AMOUNT} 늘리고 즉시 회복합니다.</div>
          </div>
        </button>
      </div>
    `;
  }

  function renderModal(snap) {
    if (snap.phase === PHASES.TITLE) {
      els.overlayModal.classList.remove('hidden');
      els.modalCard.innerHTML = `
        <div class="modal-title">🐉 던전 드래곤</div>
        <div class="modal-sub">
          Dungeon Dragon · 5×5 포커 던전 RPG<br/>
          마을에서 무기·방패·마법을 정비하고 지하 던전을 돌파하세요!
        </div>
        ${snap.hasSavedRun ? `<button type="button" class="resume-btn" id="btn-resume-run">📂 저장된 모험 이어하기</button>` : ''}
        <button type="button" class="primary-btn" id="btn-start-run">새 모험 시작</button>
      `;
      const rBtn = document.getElementById('btn-resume-run');
      if (rBtn) rBtn.addEventListener('click', () => { Audio.select(); engine.resumeSavedRun(); });
      document.getElementById('btn-start-run').addEventListener('click', () => { Audio.select(); engine.startNewRun(); });
      return;
    }

    if (snap.phase === PHASES.TOWN) {
      els.overlayModal.classList.remove('hidden');
      els.modalCard.innerHTML = `
        <div class="modal-title">🏘️ 모험가의 마을</div>
        <div class="shop-header-bar">
          <span>❤️ HP ${snap.playerHp}/${snap.playerMaxHp}</span>
          <span style="color:#fcd34d;">🪙 ${snap.gold}G</span>
          <span style="color:#a7f3d0;">${snap.shield.icon} 방${snap.shield.defense}</span>
        </div>
        <div class="town-tabs">
          <button type="button" class="town-tab-btn${activeTownTab === 'dungeon' ? ' active' : ''}" data-town-tab="dungeon">⚔️ 던전</button>
          <button type="button" class="town-tab-btn${activeTownTab === 'weapons' ? ' active' : ''}" data-town-tab="weapons">🗡️ 무기</button>
          <button type="button" class="town-tab-btn${activeTownTab === 'gear' ? ' active' : ''}" data-town-tab="gear">🛡️ 방패·마법</button>
          <button type="button" class="town-tab-btn${activeTownTab === 'inn' ? ' active' : ''}" data-town-tab="inn">⛺ 여관</button>
        </div>
        ${renderTownTabBody(snap)}
        <div class="modal-sub" style="font-size:11px;">
          무기: <strong>${snap.equippedWeapons.map((w) => w.icon + w.shortKo).join(' · ')}</strong> &nbsp;|&nbsp;
          마법: <strong>${snap.equippedSpells.map((s) => s.icon + s.shortKo).join(' · ')}</strong>
        </div>
      `;

      els.modalCard.querySelectorAll('[data-town-tab]').forEach((b) => {
        b.addEventListener('click', () => { activeTownTab = b.dataset.townTab; Audio.select(); renderModal(engine.getSnapshot()); });
      });
      els.modalCard.querySelectorAll('[data-enter-floor]').forEach((b) => {
        b.addEventListener('click', () => engine.enterDungeonFloor(Number(b.dataset.enterFloor)));
      });
      els.modalCard.querySelectorAll('[data-town-weapon]').forEach((b) => {
        b.addEventListener('click', () => engine.buyOrEquipWeapon(b.dataset.townWeapon));
      });
      els.modalCard.querySelectorAll('[data-town-shield]').forEach((b) => {
        b.addEventListener('click', () => engine.buyOrEquipShield(b.dataset.townShield));
      });
      els.modalCard.querySelectorAll('[data-town-spell]').forEach((b) => {
        b.addEventListener('click', () => engine.buyOrEquipSpell(b.dataset.townSpell));
      });
      const innBtn = document.getElementById('btn-town-inn');
      if (innBtn) innBtn.addEventListener('click', () => engine.restAtInn());
      const hpBtn = document.getElementById('btn-town-hpup');
      if (hpBtn) hpBtn.addEventListener('click', () => engine.upgradeMaxHp());
      return;
    }

    if (snap.phase === PHASES.BATTLE_VICTORY && snap.battleReward) {
      const r = snap.battleReward;
      els.overlayModal.classList.remove('hidden');
      els.modalCard.innerHTML = `
        <div class="modal-title">${r.isBoss ? `👑 ${r.floorCode} 보스 격파!` : '🏆 전투 승리!'}</div>
        <div class="modal-sub">
          <strong>${r.monsterName}</strong> 처치 · 보상 <strong style="color:#fcd34d;">🪙 +${r.goldEarned}G</strong>
          ${r.nextFloorCode ? `<br/><strong style="color:#34d399;">${r.nextFloorCode} 층이 해금되었습니다!</strong>` : ''}
        </div>
        <div class="btn-row">
          <button type="button" class="secondary-btn" id="btn-back-town">🏘️ 마을 귀환</button>
          <button type="button" class="primary-btn" id="btn-next-battle">
            ${r.isFinalBoss ? '엔딩 보기' : r.nextFloorCode ? `${r.nextFloorCode} 도전` : '다음 전투'}
          </button>
        </div>
      `;
      document.getElementById('btn-back-town').addEventListener('click', () => engine.returnToTown());
      document.getElementById('btn-next-battle').addEventListener('click', () => { Audio.select(); engine.proceedNextBattle(); });
      return;
    }

    if (snap.phase === PHASES.VICTORY || snap.phase === PHASES.GAME_OVER) {
      const isWin = snap.phase === PHASES.VICTORY;
      els.overlayModal.classList.remove('hidden');
      const bestHandText = snap.stats.bestHand ? snap.stats.bestHand.nameKo : '-';
      els.modalCard.innerHTML = `
        <div class="modal-title">${isWin ? '👑 던전 완전 정복!' : '💀 전투 패배'}</div>
        <div class="modal-sub">
          ${isWin ? 'B4F 크림슨 드래곤까지 격파했습니다!' : `${snap.floor.code} ${snap.monster.nameKo}에게 쓰러졌습니다.`}
        </div>
        <div class="stats-grid">
          <div class="stat-box"><div class="stat-label">승리한 전투</div><div class="stat-value">${snap.stats.battlesWon}회</div></div>
          <div class="stat-box"><div class="stat-label">총 가한 피해</div><div class="stat-value">${snap.stats.totalDamageDealt}</div></div>
          <div class="stat-box"><div class="stat-label">최고 족보</div><div class="stat-value" style="font-size:13px;">${bestHandText}</div></div>
          <div class="stat-box"><div class="stat-label">최대 콤보</div><div class="stat-value">${snap.stats.maxCombo}연속</div></div>
        </div>
        <button type="button" class="primary-btn" id="btn-play-again">${isWin ? '마을로 돌아가기' : '새 모험 시작'}</button>
      `;
      document.getElementById('btn-play-again').addEventListener('click', () => {
        Audio.select();
        if (isWin) engine.returnToTown();
        else engine.resetToTitle();
      });
      return;
    }

    els.overlayModal.classList.add('hidden');
  }

  function render(snap) {
    // 상단
    const isBossEnc = snap.encounterIndex === snap.encounterTotal - 1;
    els.stagePill.textContent = isBossEnc
      ? `${snap.floor.code} · BOSS`
      : `${snap.floor.code} · ${snap.encounterIndex + 1}/${snap.encounterTotal}`;
    els.deckPill.textContent = `덱 ${snap.deckCount}`;

    const isEnemyPhase = snap.phase === PHASES.ENEMY_TURN || snap.phase === PHASES.RESOLVING_ENEMY;
    const isResolvePhase = snap.phase === PHASES.RESOLVING_PLAYER || snap.phase === PHASES.RESOLVING_ENEMY;
    const isSwapPhase = snap.phase === PHASES.SWAP_SELECT;

    els.monsterPanel.classList.toggle('enemy-active', isEnemyPhase);
    if (els.monsterAvatar.dataset.monsterId !== snap.monster.id) {
      els.monsterAvatar.innerHTML = snap.monster.svg;
      els.monsterAvatar.dataset.monsterId = snap.monster.id;
    }
    els.monsterName.textContent = snap.monster.nameKo;
    els.monsterStatus.innerHTML = renderStatusHtml(snap.monsterStatus);
    els.monsterAtk.textContent = snap.monster.armor > 0
      ? `ATK x${snap.monster.atkMultiplier} · 방${snap.monster.armor}`
      : `ATK x${snap.monster.atkMultiplier}`;

    const mPct = Math.max(0, Math.min(100, (snap.monsterHp / snap.monster.maxHp) * 100));
    els.monsterHpFill.style.width = mPct + '%';
    els.monsterHpText.textContent = `${snap.monsterHp} / ${snap.monster.maxHp}`;

    els.statusBanner.textContent = snap.statusMessage;
    els.statusBanner.className = 'status-banner';
    if (isEnemyPhase) els.statusBanner.classList.add('phase-enemy');
    else if (isSwapPhase) els.statusBanner.classList.add('phase-swap');
    else if (isResolvePhase || snap.preview) els.statusBanner.classList.add('phase-resolve');

    // 중단: 5x5 보드
    const isPlayerTurn = snap.phase === PHASES.PLAYER_TURN;
    const hasSelection = isPlayerTurn && snap.selectedHandIndex !== null && snap.stagedPlacements.length < 2;
    const stagedSet = new Set(snap.stagedPlacements.map((p) => p.r + ',' + p.c));
    const enemyRecentSet = new Set(snap.recentEnemyCells.map((p) => p.r + ',' + p.c));
    const previewCells = new Set();
    if (snap.preview && snap.preview.lines.length > 0) {
      snap.preview.lines.forEach((l) => l.line.cells.forEach((cell) => previewCells.add(cell.r + ',' + cell.c)));
    }

    for (let r = 0; r < 5; r++) {
      for (let c = 0; c < 5; c++) {
        const cellEl = cellNodes[r][c];
        const card = snap.board[r][c];
        const coordKey = r + ',' + c;
        const cardKey = card ? card.id : null;
        const changed = lastBoardKeys[r][c] !== cardKey;

        cellEl.classList.toggle('occupied', Boolean(card));
        cellEl.classList.toggle('placeable', !card && hasSelection);
        cellEl.classList.toggle('match-point', !card && snap.matchPointCells.has(coordKey));
        cellEl.classList.toggle('staged-cell', isPlayerTurn && stagedSet.has(coordKey));
        cellEl.classList.toggle('enemy-recent', Boolean(card && enemyRecentSet.has(coordKey)));
        cellEl.classList.toggle('swap-candidate', isSwapPhase && Boolean(card));
        cellEl.classList.toggle(
          'swap-selected',
          Boolean(isSwapPhase && snap.swapFirstCell && snap.swapFirstCell.r === r && snap.swapFirstCell.c === c)
        );
        cellEl.classList.toggle('line-preview', previewCells.has(coordKey));

        const isHit = snap.highlightedLineCells.has(coordKey);
        cellEl.classList.toggle('line-hit-player', isHit && snap.highlightOwner === 'player');
        cellEl.classList.toggle('line-hit-enemy', isHit && snap.highlightOwner === 'enemy');

        if (changed) {
          cellEl.innerHTML = card ? renderCardHtml(card, Boolean(card)) : '';
          lastBoardKeys[r][c] = cardKey;
        }
      }
    }

    if (snap.activeLines.length > 0) {
      renderLineBeams(snap.activeLines.map((al) => ({ line: al.line, variant: al.owner })));
    } else if (snap.preview && snap.preview.lines.length > 0) {
      renderLineBeams(snap.preview.lines.map((l) => ({ line: l.line, variant: 'preview' })));
    } else {
      renderLineBeams([]);
    }

    // 하단: 플레이어 HP·골드·방패
    const pPct = Math.max(0, Math.min(100, (snap.playerHp / snap.playerMaxHp) * 100));
    els.playerHpFill.style.width = pPct + '%';
    els.playerHpFill.classList.toggle('low-hp', pPct <= 30);
    els.playerHpText.textContent = `HP ${snap.playerHp} / ${snap.playerMaxHp}`;
    els.goldPill.textContent = `🪙 ${snap.gold}G`;
    els.shieldChip.textContent = `${snap.shield.icon} 방${snap.shield.defense}`;
    els.playerStatus.innerHTML = renderStatusHtml(snap.playerStatus);

    // 무기 스왑 슬롯 (미리보기 중에도 즉시 변경 가능)
    els.weaponSlots.innerHTML = snap.equippedWeapons
      .map(
        (w) => `
      <button type="button" class="weapon-slot-btn${w.id === snap.activeWeaponId ? ' active' : ''}" data-switch-weapon="${w.id}" ${!(isPlayerTurn || isSwapPhase) ? 'disabled' : ''}>
        <span>${w.icon}</span><span>${w.shortKo}</span>
      </button>
    `
      )
      .join('');
    els.weaponSlots.querySelectorAll('[data-switch-weapon]').forEach((b) => {
      b.addEventListener('click', () => engine.switchActiveWeapon(b.dataset.switchWeapon));
    });

    // 전투당 횟수 제한 마법 버튼
    els.magicSlots.innerHTML = snap.equippedSpells
      .map((sp) => {
        const left = snap.spellUsesLeft[sp.id] || 0;
        const isSwapActive = isSwapPhase && sp.id === 'SWAP_BOARD';
        const disabled = isSwapActive ? false : !(isPlayerTurn && left > 0);
        return `
          <button type="button" class="magic-btn${isSwapActive ? ' active-mode' : ''}" data-cast-spell="${sp.id}" ${disabled ? 'disabled' : ''}>
            <span>${sp.icon}${sp.shortKo}</span>
            <span class="magic-uses">${left}</span>
          </button>
        `;
      })
      .join('');
    els.magicSlots.querySelectorAll('[data-cast-spell]').forEach((b) => {
      b.addEventListener('click', () => engine.castSpell(b.dataset.castSpell));
    });

    // 2장 배치 공격 확정 바
    const showConfirm = isPlayerTurn && snap.stagedPlacements.length === 2;
    els.confirmActionRow.classList.toggle('hidden', !showConfirm);
    if (showConfirm && snap.preview) {
      const p = snap.preview;
      if (p.lines.length > 0) {
        const handLabel = p.lines.length >= 2 ? `${p.lines.length}연속 콤보` : p.lines[0].evaluation.nameKo;
        els.btnConfirmAttack.className = 'attack-confirm-btn';
        els.btnConfirmAttack.textContent = `⚔️ ${handLabel} · ${p.finalDamage} 피해 공격!`;
      } else {
        els.btnConfirmAttack.className = 'attack-confirm-btn no-line';
        els.btnConfirmAttack.textContent = '완성 줄 없음 · 턴 종료';
      }
    }

    // 손패 4장
    els.handTray.innerHTML = '';
    for (let i = 0; i < 4; i++) {
      const slot = document.createElement('div');
      const card = snap.playerHand[i];
      if (!card) {
        slot.className = 'hand-slot empty-slot';
      } else {
        slot.className = 'hand-slot';
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'hand-card-btn' + (snap.selectedHandIndex === i ? ' selected' : '');
        btn.disabled = !isPlayerTurn || snap.stagedPlacements.length >= 2;
        btn.setAttribute('aria-label', `손패 ${Poker.formatRank(card.rank)} ${Poker.SUIT_META[card.suit].symbol}`);
        btn.innerHTML = renderCardHtml(card, false);
        btn.addEventListener('click', () => engine.selectHandCard(i));
        slot.appendChild(btn);
      }
      els.handTray.appendChild(slot);
    }

    renderModal(snap);
  }

  // 이벤트 구독
  engine.on('stateChange', (_, snap) => render(snap));

  engine.on('sfx', (payload) => {
    const name = typeof payload === 'string' ? payload : payload.type;
    if (name === 'select') Audio.select();
    else if (name === 'place') Audio.place();
    else if (name === 'undo') Audio.undo();
    else if (name === 'attack') Audio.attack(typeof payload === 'object' ? payload.rankLevel : 3);
    else if (name === 'combo') Audio.combo();
    else if (name === 'enemyHit') Audio.enemyHit();
    else if (name === 'fireball') Audio.fireball();
    else if (name === 'heal') Audio.heal();
    else if (name === 'redraw') Audio.redraw();
    else if (name === 'coin') Audio.coin();
    else if (name === 'victory') Audio.victory();
    else if (name === 'gameOver') Audio.gameOver();
  });

  engine.on('lineScored', (info) => {
    spawnFloatingCallout(`${info.evaluation.nameKo}! ${info.damage} 피해`, info.bonusLabel || '', info.owner);
    if (info.owner === 'enemy') pulseClass(els.monsterAvatar, 'attack-lunge', 360);
  });

  engine.on('comboTriggered', (info) => {
    const sub = info.bonusLabel ? `총 ${info.totalDamage} 피해 (${info.bonusLabel})` : `총 ${info.totalDamage} 피해`;
    spawnFloatingCallout(`🔥 ${info.count}연속 콤보!`, sub, info.owner === 'player' ? 'combo' : 'enemy');
  });

  engine.on('damageApplied', (info) => {
    if (info.target === 'monster') {
      pulseClass(els.monsterAvatar, 'hit-shake', 440);
      spawnPopNumber(els.monsterAvatar, `-${info.amount}`, 'damage');
    } else if (info.target === 'player') {
      pulseClass(els.playerDock, 'player-hurt', 440);
      const txt = info.amount === 0 && info.blocked > 0 ? '방어!' : `-${info.amount}`;
      spawnPopNumber(els.playerDock, txt, info.amount === 0 ? 'heal' : 'hurt');
    }
  });

  engine.on('skillUsed', (info) => {
    if (info.skillId === 'HEAL' || info.skillId === 'REGEN' || info.skillId === 'LIFESTEAL') {
      if (info.amount > 0) spawnPopNumber(els.playerDock, `+${info.amount}`, 'heal');
    } else if (info.skillId === 'SWAP_BOARD') {
      spawnFloatingCallout('🔀 보드 교체', '카드 위치 변경 완료', 'system');
    } else if (info.skillId === 'REDRAW') {
      spawnFloatingCallout('🔄 손패 교체', '새 카드 4장 보충', 'system');
    } else if (info.skillId === 'POISON_MIST') {
      spawnFloatingCallout('☠️ 맹독 안개', `${info.amount} 피해 + 독`, 'player');
    } else if (info.skillId === 'LIGHTNING') {
      spawnFloatingCallout('⚡ 번개 낙하!', `${info.amount} 피해 + 적 기절!`, 'player');
    }
  });

  engine.on('stunSkipped', (info) => {
    spawnFloatingCallout('⚡ 기절!', `${info.monsterName} 턴 스킵`, 'system');
  });

  engine.on('boardReset', () => {
    Audio.boardReset();
    spawnFloatingCallout('🃏 보드 리셋', '새 덱으로 중앙 3×3 재배치', 'system');
  });

  els.btnUndo.addEventListener('click', () => engine.undoStagedCard());
  els.btnConfirmAttack.addEventListener('click', () => engine.confirmPlayerAttack());
  els.btnHelp.addEventListener('click', () => {
    Audio.select();
    renderPaytable(engine.getSnapshot());
    els.paytableOverlay.classList.remove('hidden');
  });
  els.btnClosePaytable.addEventListener('click', () => els.paytableOverlay.classList.add('hidden'));
  els.paytableOverlay.addEventListener('click', (e) => {
    if (e.target === els.paytableOverlay) els.paytableOverlay.classList.add('hidden');
  });
  els.btnMute.addEventListener('click', () => {
    els.btnMute.textContent = Audio.toggleMute() ? '🔇' : '🔊';
  });
  els.btnTown.addEventListener('click', () => engine.returnToTown());

  if ('serviceWorker' in navigator && /^https?:$/i.test(window.location.protocol)) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(() => {});
    });
  }

  root.SNP.engine = engine;
  initBoardDom();
  render(engine.getSnapshot());
})(window);
