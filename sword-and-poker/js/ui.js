/**
 * Sword & Poker — Mobile-First DOM Renderer & Interaction Controller
 */
(function (root) {
  'use strict';

  const { Poker, Data, Audio, GameEngine } = root.SNP;
  const { PHASES, WEAPONS, MONSTERS, STAGE_CLEAR_HEAL } = Data;

  const engine = new GameEngine();

  // DOM Cache
  const els = {
    stagePill: document.getElementById('stage-pill'),
    turnPill: document.getElementById('turn-pill'),
    deckPill: document.getElementById('deck-pill'),
    linesPill: document.getElementById('lines-pill'),
    btnHelp: document.getElementById('btn-help'),
    btnMute: document.getElementById('btn-mute'),
    btnRestart: document.getElementById('btn-restart'),

    monsterPanel: document.getElementById('monster-panel'),
    monsterAvatar: document.getElementById('monster-avatar'),
    monsterName: document.getElementById('monster-name'),
    monsterAtk: document.getElementById('monster-atk'),
    monsterHpFill: document.getElementById('monster-hp-fill'),
    monsterHpText: document.getElementById('monster-hp-text'),
    statusBanner: document.getElementById('status-banner'),

    boardGrid: document.getElementById('board-grid'),
    fxLayer: document.getElementById('fx-layer'),

    playerDock: document.getElementById('player-dock'),
    weaponChip: document.getElementById('weapon-chip'),
    playerHpFill: document.getElementById('player-hp-fill'),
    playerHpText: document.getElementById('player-hp-text'),
    btnUndo: document.getElementById('btn-undo'),
    btnRedraw: document.getElementById('btn-redraw'),
    btnHeal: document.getElementById('btn-heal'),
    cdRedraw: document.getElementById('cd-redraw'),
    cdHeal: document.getElementById('cd-heal'),
    handTray: document.getElementById('hand-tray'),

    overlayModal: document.getElementById('overlay-modal'),
    modalCard: document.getElementById('modal-card'),
    paytableOverlay: document.getElementById('paytable-overlay'),
    paytableList: document.getElementById('paytable-list'),
    btnClosePaytable: document.getElementById('btn-close-paytable'),
  };

  let lastBoardKeys = Array.from({ length: 5 }, () => Array(5).fill(null));
  let selectedModalWeaponId = WEAPONS[0].id;

  // Build 25 board cell DOM nodes once
  const cellNodes = [];
  function initBoardDom() {
    els.boardGrid.innerHTML = '';
    for (let r = 0; r < 5; r++) {
      cellNodes[r] = [];
      for (let c = 0; c < 5; c++) {
        const cell = document.createElement('button');
        cell.type = 'button';
        cell.className = 'board-cell';
        cell.dataset.r = String(r);
        cell.dataset.c = String(c);
        cell.setAttribute('aria-label', `보드 ${r + 1}행 ${c + 1}열`);
        if (r >= 1 && r <= 3 && c >= 1 && c <= 3) {
          cell.classList.add('center-zone');
        }
        cell.addEventListener('click', () => {
          engine.handleBoardCellTap(r, c);
        });
        els.boardGrid.appendChild(cell);
        cellNodes[r][c] = cell;
      }
    }
  }

  function renderCardHtml(card, isJustPlaced) {
    const meta = Poker.SUIT_META[card.suit];
    const rankStr = Poker.formatRank(card.rank);
    const colorClass = meta.color === 'red' ? 'suit-red' : 'suit-black';
    const animClass = isJustPlaced ? ' just-placed' : '';
    return `
      <div class="playing-card ${colorClass}${animClass}">
        <div class="card-corner">
          <span class="card-rank">${rankStr}</span>
          <span class="card-mini-suit">${meta.symbol}</span>
        </div>
        <div class="card-center-suit">${meta.symbol}</div>
      </div>
    `;
  }

  function spawnFloatingCallout(title, sub, variant) {
    const el = document.createElement('div');
    el.className = 'fx-callout ' + (variant || 'player');
    el.innerHTML =
      `<div class="fx-title">${title}</div>` +
      (sub ? `<div class="fx-sub">${sub}</div>` : '');
    els.fxLayer.appendChild(el);
    setTimeout(() => {
      el.remove();
    }, 1200);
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
    const weapon = snap.weapon;
    els.paytableList.innerHTML = Poker.POKER_HAND_LIST.map((hand) => {
      const bonus = weapon.applyLineBonus(hand);
      const dmgText =
        bonus.bonus > 0
          ? `${bonus.damage} DMG <small style="color:#7dd3fc">(+${bonus.bonus})</small>`
          : `${hand.baseDamage} DMG`;
      return `
        <div class="paytable-row">
          <div>
            <span class="paytable-name">${hand.nameKo}</span>
            <span class="paytable-en">${hand.nameEn}</span>
          </div>
          <div class="paytable-dmg">${dmgText}</div>
        </div>
      `;
    }).join('');
  }

  function renderWeaponOptionsHtml(activeId) {
    return `
      <div class="weapon-list">
        ${WEAPONS.map((w) => {
          const active = w.id === activeId ? ' active' : '';
          return `
            <button type="button" class="weapon-option${active}" data-weapon-id="${w.id}">
              <div class="weapon-opt-icon">${w.icon}</div>
              <div class="weapon-opt-body">
                <div class="weapon-opt-name">
                  <span>${w.nameKo}</span>
                  <span class="weapon-opt-tag">${w.shortTag}</span>
                </div>
                <div class="weapon-opt-desc">${w.desc}</div>
              </div>
            </button>
          `;
        }).join('')}
      </div>
    `;
  }

  function bindWeaponSelectors(container, onSelect) {
    container.querySelectorAll('.weapon-option').forEach((btn) => {
      btn.addEventListener('click', () => {
        selectedModalWeaponId = btn.dataset.weaponId;
        Audio.select();
        container.querySelectorAll('.weapon-option').forEach((b) => {
          b.classList.toggle('active', b.dataset.weaponId === selectedModalWeaponId);
        });
        if (onSelect) onSelect(selectedModalWeaponId);
      });
    });
  }

  function renderModal(snap) {
    if (snap.phase === PHASES.TITLE) {
      selectedModalWeaponId = snap.weaponId;
      els.overlayModal.classList.remove('hidden');
      els.modalCard.innerHTML = `
        <div class="modal-title">⚔️ SWORD &amp; POKER</div>
        <div class="modal-sub">
          5×5 보드에 매 턴 <strong>카드 2장</strong>을 배치해<br/>
          가로·세로·대각선 <strong>5장 포커 족보</strong>로 몬스터를 공격하세요!
        </div>
        <div style="font-size:12px;font-weight:800;color:#fde68a;">장비(무기) 선택</div>
        ${renderWeaponOptionsHtml(selectedModalWeaponId)}
        <button type="button" class="primary-btn" id="btn-start-run">던전 입장 (STAGE 1)</button>
      `;
      bindWeaponSelectors(els.modalCard, (id) => engine.setWeapon(id));
      document.getElementById('btn-start-run').addEventListener('click', () => {
        Audio.select();
        engine.startNewRun(selectedModalWeaponId);
      });
      return;
    }

    if (snap.phase === PHASES.STAGE_CLEAR) {
      selectedModalWeaponId = snap.weaponId;
      const nextMonster = MONSTERS[snap.stageIndex + 1];
      els.overlayModal.classList.remove('hidden');
      els.modalCard.innerHTML = `
        <div class="modal-title">🏆 STAGE ${snap.stageIndex + 1} CLEAR!</div>
        <div class="modal-sub">
          <strong>${snap.monster.nameKo}</strong> 처치 완료!<br/>
          휴식 보너스: <strong style="color:#34d399;">HP +${STAGE_CLEAR_HEAL} 회복</strong>
        </div>
        ${
          nextMonster
            ? `<div class="next-boss-preview">
                ${nextMonster.svg}
                <div>
                  <div style="font-size:11px;color:#fca5a5;font-weight:800;">NEXT STAGE ${nextMonster.stage}/${MONSTERS.length}</div>
                  <div style="font-size:14px;font-weight:900;">${nextMonster.nameKo}</div>
                  <div style="font-size:11px;color:#cbd5e1;">HP ${nextMonster.maxHp} · 공격력 배율 x${nextMonster.atkMultiplier}</div>
                </div>
              </div>`
            : ''
        }
        <div style="font-size:12px;font-weight:800;color:#fde68a;">무기 유지 또는 교체</div>
        ${renderWeaponOptionsHtml(selectedModalWeaponId)}
        <button type="button" class="primary-btn" id="btn-next-stage">다음 스테이지 도전</button>
      `;
      bindWeaponSelectors(els.modalCard);
      document.getElementById('btn-next-stage').addEventListener('click', () => {
        Audio.select();
        engine.proceedToNextStage(selectedModalWeaponId);
      });
      return;
    }

    if (snap.phase === PHASES.VICTORY || snap.phase === PHASES.GAME_OVER) {
      const isWin = snap.phase === PHASES.VICTORY;
      els.overlayModal.classList.remove('hidden');
      const bestHandText = snap.stats.bestHand ? snap.stats.bestHand.nameKo : '-';
      els.modalCard.innerHTML = `
        <div class="modal-title">${isWin ? '👑 DUNGEON CLEARED!' : '💀 GAME OVER'}</div>
        <div class="modal-sub">
          ${
            isWin
              ? '크림슨 드래곤까지 모두 물리치고 전설의 포커 기사가 되었습니다!'
              : `${snap.monster.nameKo}에게 쓰러졌습니다. 전략을 다듬어 다시 도전하세요!`
          }
        </div>
        <div class="stats-grid">
          <div class="stat-box">
            <div class="stat-label">총 가한 피해</div>
            <div class="stat-value">${snap.stats.totalDamageDealt}</div>
          </div>
          <div class="stat-box">
            <div class="stat-label">완성한 5장 줄</div>
            <div class="stat-value">${snap.stats.totalLinesCompleted}줄</div>
          </div>
          <div class="stat-box">
            <div class="stat-label">최고 족보</div>
            <div class="stat-value" style="font-size:13px;">${bestHandText}</div>
          </div>
          <div class="stat-box">
            <div class="stat-label">최대 동시 콤보</div>
            <div class="stat-value">${snap.stats.maxCombo}x</div>
          </div>
        </div>
        <button type="button" class="primary-btn" id="btn-play-again">새 게임 시작</button>
      `;
      document.getElementById('btn-play-again').addEventListener('click', () => {
        Audio.select();
        engine.resetToTitle();
      });
      return;
    }

    els.overlayModal.classList.add('hidden');
  }

  function render(snap) {
    // 1. Top utility bar
    els.stagePill.textContent = `ST ${snap.stageIndex + 1}/${snap.totalStages}`;
    els.turnPill.textContent = `T${snap.turnNumber}`;
    els.deckPill.textContent = `🃏 ${snap.deckCount}`;
    els.linesPill.textContent = `줄 ${snap.scoredLines.size}/12`;

    // 2. Monster HUD
    const isEnemyPhase =
      snap.phase === PHASES.ENEMY_TURN || snap.phase === PHASES.RESOLVING_ENEMY;
    const isResolvePhase =
      snap.phase === PHASES.RESOLVING_PLAYER || snap.phase === PHASES.RESOLVING_ENEMY;

    els.monsterPanel.classList.toggle('enemy-active', isEnemyPhase);
    if (els.monsterAvatar.dataset.monsterId !== snap.monster.id) {
      els.monsterAvatar.innerHTML = snap.monster.svg;
      els.monsterAvatar.dataset.monsterId = snap.monster.id;
    }
    els.monsterName.textContent = snap.monster.nameKo;
    els.monsterAtk.textContent = `ATK x${snap.monster.atkMultiplier}`;
    const mPct = Math.max(0, Math.min(100, (snap.monsterHp / snap.monster.maxHp) * 100));
    els.monsterHpFill.style.width = mPct + '%';
    els.monsterHpText.textContent = `HP ${snap.monsterHp} / ${snap.monster.maxHp}`;

    els.statusBanner.textContent = snap.statusMessage;
    els.statusBanner.className = 'status-banner';
    if (isEnemyPhase) els.statusBanner.classList.add('phase-enemy');
    else if (isResolvePhase) els.statusBanner.classList.add('phase-resolve');

    // 3. 5x5 Board Grid
    const isPlayerTurn = snap.phase === PHASES.PLAYER_TURN;
    const hasSelection = isPlayerTurn && snap.selectedHandIndex !== null;
    const stagedFirst = snap.stagedPlacements.length === 1 ? snap.stagedPlacements[0] : null;
    const enemyRecentSet = new Set(snap.recentEnemyCells.map((p) => p.r + ',' + p.c));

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
        cellEl.classList.toggle(
          'staged-cell',
          Boolean(stagedFirst && stagedFirst.r === r && stagedFirst.c === c)
        );
        cellEl.classList.toggle('enemy-recent', Boolean(card && enemyRecentSet.has(coordKey)));

        const isHit = snap.highlightedLineCells.has(coordKey);
        cellEl.classList.toggle('line-hit-player', isHit && snap.highlightOwner === 'player');
        cellEl.classList.toggle('line-hit-enemy', isHit && snap.highlightOwner === 'enemy');

        if (changed) {
          cellEl.innerHTML = card ? renderCardHtml(card, Boolean(card)) : '';
          lastBoardKeys[r][c] = cardKey;
        }
      }
    }

    // 4. Player Dock & Skills
    els.weaponChip.innerHTML = `
      <span>${snap.weapon.icon} ${snap.weapon.nameKo}</span>
      <span class="weapon-tag">${snap.weapon.shortTag}</span>
    `;
    const pPct = Math.max(0, Math.min(100, (snap.playerHp / snap.playerMaxHp) * 100));
    els.playerHpFill.style.width = pPct + '%';
    els.playerHpFill.classList.toggle('low-hp', pPct <= 30);
    els.playerHpText.textContent = `HP ${snap.playerHp} / ${snap.playerMaxHp}`;

    // Undo button
    const canUndo = isPlayerTurn && snap.stagedPlacements.length === 1;
    els.btnUndo.disabled = !canUndo;

    // Redraw skill
    const cdRedraw = snap.skillCooldowns.REDRAW;
    els.btnRedraw.disabled = !isPlayerTurn || cdRedraw > 0;
    els.cdRedraw.textContent = cdRedraw > 0 ? `CD ${cdRedraw}` : 'READY';

    // Heal skill
    const cdHeal = snap.skillCooldowns.HEAL;
    els.btnHeal.disabled = !isPlayerTurn || cdHeal > 0 || snap.playerHp >= snap.playerMaxHp;
    els.cdHeal.textContent = cdHeal > 0 ? `CD ${cdHeal}` : 'READY';

    // 5. Player 4-card Hand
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
        btn.disabled = !isPlayerTurn;
        btn.setAttribute('aria-label', `손패 ${Poker.formatRank(card.rank)} ${Poker.SUIT_META[card.suit].name}`);
        btn.innerHTML = renderCardHtml(card, false);
        btn.addEventListener('click', () => engine.selectHandCard(i));
        slot.appendChild(btn);
      }
      els.handTray.appendChild(slot);
    }

    // 6. Modals
    renderModal(snap);
  }

  // =========================================================================
  // Engine Event Subscriptions (FX, Animations, SFX)
  // =========================================================================
  engine.on('stateChange', (_, snap) => render(snap));

  engine.on('sfx', (payload) => {
    const name = typeof payload === 'string' ? payload : payload.type;
    if (name === 'select') Audio.select();
    else if (name === 'place') Audio.place();
    else if (name === 'undo') Audio.undo();
    else if (name === 'attack') Audio.attack(typeof payload === 'object' ? payload.rankLevel : 3);
    else if (name === 'combo') Audio.combo();
    else if (name === 'enemyHit') Audio.enemyHit();
    else if (name === 'heal') Audio.heal();
    else if (name === 'redraw') Audio.redraw();
    else if (name === 'victory') Audio.victory();
    else if (name === 'gameOver') Audio.gameOver();
  });

  engine.on('lineScored', (info) => {
    const title = `${info.evaluation.nameEn}! ${info.damage} DMG`;
    const subParts = [info.evaluation.nameKo];
    if (info.bonusLabel) subParts.push(info.bonusLabel);
    spawnFloatingCallout(title, subParts.join(' · '), info.owner);
    if (info.owner === 'enemy') {
      pulseClass(els.monsterAvatar, 'attack-lunge', 360);
    }
  });

  engine.on('comboTriggered', (info) => {
    const sub = info.bonusLabel
      ? `총 ${info.totalDamage} DMG (${info.bonusLabel})`
      : `총 ${info.totalDamage} DMG`;
    spawnFloatingCallout(`🔥 ${info.count}x COMBO!`, sub, info.owner === 'player' ? 'combo' : 'enemy');
  });

  engine.on('damageApplied', (info) => {
    if (info.target === 'monster') {
      pulseClass(els.monsterAvatar, 'hit-shake', 440);
      spawnPopNumber(els.monsterAvatar, `-${info.amount}`, 'damage');
    } else if (info.target === 'player') {
      pulseClass(els.playerDock, 'player-hurt', 440);
      spawnPopNumber(els.playerDock, `-${info.amount}`, 'hurt');
    }
  });

  engine.on('skillUsed', (info) => {
    if (info.skillId === 'HEAL') {
      spawnPopNumber(els.playerDock, `+${info.amount} HP`, 'heal');
    } else if (info.skillId === 'REDRAW') {
      spawnFloatingCallout('🔄 REDRAW!', '새 손패 4장 보충', 'system');
    }
  });

  engine.on('boardReset', () => {
    Audio.boardReset();
    spawnFloatingCallout('🃏 BOARD RESET', '새 덱으로 중앙 3×3 재배치', 'system');
  });

  // =========================================================================
  // Static Button Bindings
  // =========================================================================
  els.btnUndo.addEventListener('click', () => engine.undoStagedCard());
  els.btnRedraw.addEventListener('click', () => engine.useSkill('REDRAW'));
  els.btnHeal.addEventListener('click', () => engine.useSkill('HEAL'));

  els.btnHelp.addEventListener('click', () => {
    Audio.select();
    renderPaytable(engine.getSnapshot());
    els.paytableOverlay.classList.remove('hidden');
  });

  els.btnClosePaytable.addEventListener('click', () => {
    els.paytableOverlay.classList.add('hidden');
  });

  els.paytableOverlay.addEventListener('click', (e) => {
    if (e.target === els.paytableOverlay) {
      els.paytableOverlay.classList.add('hidden');
    }
  });

  els.btnMute.addEventListener('click', () => {
    const muted = Audio.toggleMute();
    els.btnMute.textContent = muted ? '🔇' : '🔊';
  });

  els.btnRestart.addEventListener('click', () => {
    Audio.select();
    engine.resetToTitle();
  });

  // PWA Service Worker registration (only over http/https to avoid file:// errors)
  if ('serviceWorker' in navigator && /^https?:$/i.test(window.location.protocol)) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    });
  }

  // Expose engine for debugging / automated inspection
  root.SNP.engine = engine;

  initBoardDom();
  render(engine.getSnapshot());
})(window);
