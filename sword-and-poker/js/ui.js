/**
 * 소드 앤 포커 (오리지널 확장판) — 100% 한국어 모바일 UI 렌더러
 */
(function (root) {
  'use strict';

  const { Poker, Data, Audio, GameEngine } = root.SNP;
  const {
    PHASES,
    WEAPONS,
    SHIELDS,
    MONSTERS,
    STAGE_CLEAR_HEAL,
    SHOP_INN_COST,
    SHOP_HP_UP_COST,
    SHOP_HP_UP_AMOUNT,
  } = Data;

  const engine = new GameEngine();

  const els = {
    stagePill: document.getElementById('stage-pill'),
    goldPill: document.getElementById('gold-pill'),
    deckPill: document.getElementById('deck-pill'),
    linesPill: document.getElementById('lines-pill'),
    btnHelp: document.getElementById('btn-help'),
    btnMute: document.getElementById('btn-mute'),
    btnRestart: document.getElementById('btn-restart'),

    monsterPanel: document.getElementById('monster-panel'),
    monsterAvatar: document.getElementById('monster-avatar'),
    monsterName: document.getElementById('monster-name'),
    monsterStatus: document.getElementById('monster-status'),
    monsterArmor: document.getElementById('monster-armor'),
    monsterAtk: document.getElementById('monster-atk'),
    monsterHpFill: document.getElementById('monster-hp-fill'),
    monsterHpText: document.getElementById('monster-hp-text'),
    statusBanner: document.getElementById('status-banner'),

    boardGrid: document.getElementById('board-grid'),
    fxLayer: document.getElementById('fx-layer'),

    playerDock: document.getElementById('player-dock'),
    weaponChip: document.getElementById('weapon-chip'),
    shieldChip: document.getElementById('shield-chip'),
    playerStatus: document.getElementById('player-status'),
    playerHpFill: document.getElementById('player-hp-fill'),
    playerHpText: document.getElementById('player-hp-text'),
    btnUndo: document.getElementById('btn-undo'),
    btnRedraw: document.getElementById('btn-redraw'),
    btnHeal: document.getElementById('btn-heal'),
    btnFireball: document.getElementById('btn-fireball'),
    cdRedraw: document.getElementById('cd-redraw'),
    cdHeal: document.getElementById('cd-heal'),
    cdFireball: document.getElementById('cd-fireball'),
    handTray: document.getElementById('hand-tray'),

    overlayModal: document.getElementById('overlay-modal'),
    modalCard: document.getElementById('modal-card'),
    paytableOverlay: document.getElementById('paytable-overlay'),
    paytableList: document.getElementById('paytable-list'),
    btnClosePaytable: document.getElementById('btn-close-paytable'),
  };

  let lastBoardKeys = Array.from({ length: 5 }, () => Array(5).fill(null));
  let selectedStarterWeaponId = WEAPONS[0].id;
  let activeShopTab = 'weapons'; // 'weapons' | 'shields' | 'inn'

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

  function renderStatusHtml(statusObj) {
    const parts = [];
    if (statusObj.poison > 0) {
      parts.push(`<span class="status-tag poison">☠️독${statusObj.poison}</span>`);
    }
    if (statusObj.burn > 0) {
      parts.push(`<span class="status-tag burn">🔥화상${statusObj.burn}</span>`);
    }
    return parts.join('');
  }

  function spawnFloatingCallout(title, sub, variant) {
    const el = document.createElement('div');
    el.className = 'fx-callout ' + (variant || 'player');
    el.innerHTML =
      `<div class="fx-title">${title}</div>` +
      (sub ? `<div class="fx-sub">${sub}</div>` : '');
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
    const weapon = snap.weapon;
    els.paytableList.innerHTML = Poker.POKER_HAND_LIST.map((hand) => {
      const bonus = weapon.applyLineBonus(hand);
      const dmgText =
        bonus.bonus > 0
          ? `${bonus.damage} 피해 <small style="color:#7dd3fc">(+${bonus.bonus})</small>`
          : `${hand.baseDamage} 피해`;
      return `
        <div class="paytable-row">
          <span class="paytable-name">${hand.nameKo}</span>
          <span class="paytable-dmg">${dmgText}</span>
        </div>
      `;
    }).join('');
  }

  function renderShopBodyHtml(snap) {
    if (activeShopTab === 'weapons') {
      return `
        <div class="weapon-list">
          ${WEAPONS.map((w) => {
            const owned = snap.ownedWeapons.has(w.id);
            const equipped = snap.weaponId === w.id;
            const canAfford = owned || snap.gold >= w.price;
            const badge = equipped
              ? `<span class="weapon-opt-tag equipped">장착 중</span>`
              : owned
                ? `<span class="weapon-opt-tag">보유 · 교체</span>`
                : `<span class="weapon-opt-tag price">🪙 ${w.price}G</span>`;
            return `
              <button type="button" class="weapon-option${equipped ? ' active' : ''}" data-shop-weapon="${w.id}" ${!canAfford ? 'disabled' : ''}>
                <div class="weapon-opt-icon">${w.icon}</div>
                <div class="weapon-opt-body">
                  <div class="weapon-opt-name">
                    <span>${w.nameKo}</span>
                    ${badge}
                  </div>
                  <div class="weapon-opt-desc">${w.desc}</div>
                </div>
              </button>
            `;
          }).join('')}
        </div>
      `;
    }

    if (activeShopTab === 'shields') {
      return `
        <div class="weapon-list">
          ${SHIELDS.map((s) => {
            const owned = snap.ownedShields.has(s.id);
            const equipped = snap.shieldId === s.id;
            const canAfford = owned || snap.gold >= s.price;
            const badge = equipped
              ? `<span class="weapon-opt-tag equipped">장착 중</span>`
              : owned
                ? `<span class="weapon-opt-tag">보유 · 교체</span>`
                : `<span class="weapon-opt-tag price">🪙 ${s.price}G</span>`;
            return `
              <button type="button" class="weapon-option${equipped ? ' active' : ''}" data-shop-shield="${s.id}" ${!canAfford ? 'disabled' : ''}>
                <div class="weapon-opt-icon">${s.icon}</div>
                <div class="weapon-opt-body">
                  <div class="weapon-opt-name">
                    <span>${s.nameKo}</span>
                    ${badge}
                  </div>
                  <div class="weapon-opt-desc">${s.desc}</div>
                </div>
              </button>
            `;
          }).join('')}
        </div>
      `;
    }

    const canInn = snap.gold >= SHOP_INN_COST && snap.playerHp < snap.playerMaxHp;
    const canHpUp = snap.gold >= SHOP_HP_UP_COST;
    return `
      <div class="weapon-list">
        <button type="button" class="weapon-option" id="btn-shop-inn" ${!canInn ? 'disabled' : ''}>
          <div class="weapon-opt-icon">⛺</div>
          <div class="weapon-opt-body">
            <div class="weapon-opt-name">
              <span>던전 여관 휴식</span>
              <span class="weapon-opt-tag price">🪙 ${SHOP_INN_COST}G</span>
            </div>
            <div class="weapon-opt-desc">플레이어 체력을 최대치(${snap.playerMaxHp})까지 완전히 회복합니다.</div>
          </div>
        </button>
        <button type="button" class="weapon-option" id="btn-shop-hpup" ${!canHpUp ? 'disabled' : ''}>
          <div class="weapon-opt-icon">❤️</div>
          <div class="weapon-opt-body">
            <div class="weapon-opt-name">
              <span>생명의 비약 (최대 체력 +${SHOP_HP_UP_AMOUNT})</span>
              <span class="weapon-opt-tag price">🪙 ${SHOP_HP_UP_COST}G</span>
            </div>
            <div class="weapon-opt-desc">최대 체력을 영구적으로 ${SHOP_HP_UP_AMOUNT} 늘리고 즉시 ${SHOP_HP_UP_AMOUNT} 회복합니다.</div>
          </div>
        </button>
      </div>
    `;
  }

  function renderModal(snap) {
    if (snap.phase === PHASES.TITLE) {
      const starters = WEAPONS.filter((w) => w.starter);
      if (!starters.some((w) => w.id === selectedStarterWeaponId)) {
        selectedStarterWeaponId = starters[0].id;
      }
      els.overlayModal.classList.remove('hidden');
      els.modalCard.innerHTML = `
        <div class="modal-title">⚔️ 소드 앤 포커</div>
        <div class="modal-sub">
          5×5 보드에 매 턴 <strong>카드 2장</strong>을 놓아<br/>
          포커 족보로 7층 던전의 보스를 격파하세요!
        </div>
        ${
          snap.hasSavedRun
            ? `<button type="button" class="resume-btn" id="btn-resume-run">📂 저장된 모험 이어하기</button>`
            : ''
        }
        <div style="font-size:12px;font-weight:800;color:#fde68a;">초기 무기 선택 (무료 지급)</div>
        <div class="weapon-list">
          ${starters
            .map(
              (w) => `
            <button type="button" class="weapon-option${w.id === selectedStarterWeaponId ? ' active' : ''}" data-starter-weapon="${w.id}">
              <div class="weapon-opt-icon">${w.icon}</div>
              <div class="weapon-opt-body">
                <div class="weapon-opt-name">
                  <span>${w.nameKo}</span>
                  <span class="weapon-opt-tag">${w.shortTag}</span>
                </div>
                <div class="weapon-opt-desc">${w.desc}</div>
              </div>
            </button>
          `
            )
            .join('')}
        </div>
        <button type="button" class="primary-btn" id="btn-start-run">1층 던전 입장</button>
      `;

      const resumeBtn = document.getElementById('btn-resume-run');
      if (resumeBtn) {
        resumeBtn.addEventListener('click', () => {
          Audio.select();
          engine.resumeSavedRun();
        });
      }

      els.modalCard.querySelectorAll('[data-starter-weapon]').forEach((btn) => {
        btn.addEventListener('click', () => {
          selectedStarterWeaponId = btn.dataset.starterWeapon;
          Audio.select();
          engine.setWeapon(selectedStarterWeaponId);
        });
      });

      document.getElementById('btn-start-run').addEventListener('click', () => {
        Audio.select();
        engine.startNewRun(selectedStarterWeaponId);
      });
      return;
    }

    if (snap.phase === PHASES.STAGE_CLEAR) {
      const nextMonster = MONSTERS[snap.stageIndex + 1];
      els.overlayModal.classList.remove('hidden');
      els.modalCard.innerHTML = `
        <div class="modal-title">🏆 ${snap.stageIndex + 1}층 클리어 · 던전 상점</div>
        <div class="modal-sub">
          <strong>${snap.monster.nameKo}</strong> 처치! 보상 <strong style="color:#fcd34d;">+${snap.lastGoldEarned}G</strong> · 휴식 <strong style="color:#34d399;">체력 +${STAGE_CLEAR_HEAL}</strong>
        </div>
        <div class="shop-header-bar">
          <span>❤️ 체력 ${snap.playerHp}/${snap.playerMaxHp}</span>
          <span style="color:#fcd34d;">🪙 보유 골드 ${snap.gold}G</span>
        </div>
        <div class="shop-tabs">
          <button type="button" class="shop-tab-btn${activeShopTab === 'weapons' ? ' active' : ''}" data-shop-tab="weapons">⚔️ 무기</button>
          <button type="button" class="shop-tab-btn${activeShopTab === 'shields' ? ' active' : ''}" data-shop-tab="shields">🛡️ 방패</button>
          <button type="button" class="shop-tab-btn${activeShopTab === 'inn' ? ' active' : ''}" data-shop-tab="inn">⛺ 여관·강화</button>
        </div>
        ${renderShopBodyHtml(snap)}
        ${
          nextMonster
            ? `<div class="next-boss-preview">
                ${nextMonster.svg}
                <div>
                  <div style="font-size:10.5px;color:#fca5a5;font-weight:800;">다음 층 (${nextMonster.floor}F / ${MONSTERS.length}F)</div>
                  <div style="font-size:13.5px;font-weight:900;">${nextMonster.nameKo}</div>
                  <div style="font-size:10.5px;color:#cbd5e1;">체력 ${nextMonster.maxHp} · 공격 x${nextMonster.atkMultiplier} · ${nextMonster.trait}</div>
                </div>
              </div>`
            : ''
        }
        <button type="button" class="primary-btn" id="btn-next-stage">${nextMonster ? `${nextMonster.floor}층 도전하기` : '다음으로'}</button>
      `;

      els.modalCard.querySelectorAll('[data-shop-tab]').forEach((tabBtn) => {
        tabBtn.addEventListener('click', () => {
          activeShopTab = tabBtn.dataset.shopTab;
          Audio.select();
          renderModal(engine.getSnapshot());
        });
      });

      els.modalCard.querySelectorAll('[data-shop-weapon]').forEach((btn) => {
        btn.addEventListener('click', () => engine.buyOrEquipWeapon(btn.dataset.shopWeapon));
      });

      els.modalCard.querySelectorAll('[data-shop-shield]').forEach((btn) => {
        btn.addEventListener('click', () => engine.buyOrEquipShield(btn.dataset.shopShield));
      });

      const innBtn = document.getElementById('btn-shop-inn');
      if (innBtn) innBtn.addEventListener('click', () => engine.buyInnRest());
      const hpBtn = document.getElementById('btn-shop-hpup');
      if (hpBtn) hpBtn.addEventListener('click', () => engine.buyMaxHpUp());

      document.getElementById('btn-next-stage').addEventListener('click', () => {
        Audio.select();
        engine.proceedToNextStage();
      });
      return;
    }

    if (snap.phase === PHASES.VICTORY || snap.phase === PHASES.GAME_OVER) {
      const isWin = snap.phase === PHASES.VICTORY;
      els.overlayModal.classList.remove('hidden');
      const bestHandText = snap.stats.bestHand ? snap.stats.bestHand.nameKo : '-';
      els.modalCard.innerHTML = `
        <div class="modal-title">${isWin ? '👑 던전 완전 정복!' : '💀 모험 실패'}</div>
        <div class="modal-sub">
          ${
            isWin
              ? '7층 크림슨 드래곤까지 모두 격파하고 전설의 포커 기사가 되었습니다!'
              : `${snap.stageIndex + 1}층 ${snap.monster.nameKo}에게 쓰러졌습니다. 장비를 전략적으로 조합해 다시 도전하세요!`
          }
        </div>
        <div class="stats-grid">
          <div class="stat-box">
            <div class="stat-label">도달 층수</div>
            <div class="stat-value">${snap.stageIndex + 1}F / ${snap.totalStages}F</div>
          </div>
          <div class="stat-box">
            <div class="stat-label">총 가한 피해</div>
            <div class="stat-value">${snap.stats.totalDamageDealt}</div>
          </div>
          <div class="stat-box">
            <div class="stat-label">최고 포커 족보</div>
            <div class="stat-value" style="font-size:13px;">${bestHandText}</div>
          </div>
          <div class="stat-box">
            <div class="stat-label">최대 동시 콤보</div>
            <div class="stat-value">${snap.stats.maxCombo}연속</div>
          </div>
        </div>
        <button type="button" class="primary-btn" id="btn-play-again">새 모험 시작</button>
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
    // 1. 상단 바
    els.stagePill.textContent = `${snap.stageIndex + 1}F/${snap.totalStages}F`;
    els.goldPill.textContent = `🪙 ${snap.gold}G`;
    els.deckPill.textContent = `덱 ${snap.deckCount}`;
    els.linesPill.textContent = `줄 ${snap.scoredLines.size}/12`;

    // 2. 몬스터 HUD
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
    els.monsterStatus.innerHTML = renderStatusHtml(snap.monsterStatus);
    els.monsterAtk.textContent = `공격 x${snap.monster.atkMultiplier}`;
    if (snap.monster.armor > 0) {
      els.monsterArmor.classList.remove('hidden');
      els.monsterArmor.textContent = `방어 ${snap.monster.armor}`;
    } else {
      els.monsterArmor.classList.add('hidden');
    }

    const mPct = Math.max(0, Math.min(100, (snap.monsterHp / snap.monster.maxHp) * 100));
    els.monsterHpFill.style.width = mPct + '%';
    els.monsterHpText.textContent = `체력 ${snap.monsterHp} / ${snap.monster.maxHp}`;

    els.statusBanner.textContent = snap.statusMessage;
    els.statusBanner.className = 'status-banner';
    if (isEnemyPhase) els.statusBanner.classList.add('phase-enemy');
    else if (isResolvePhase) els.statusBanner.classList.add('phase-resolve');

    // 3. 5x5 보드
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

    // 4. 플레이어 장비, 상태이상, 체력, 마법
    els.weaponChip.textContent = `${snap.weapon.icon} ${snap.weapon.nameKo}`;
    els.shieldChip.textContent = `${snap.shield.icon} ${snap.shield.nameKo}(방${snap.shield.defense})`;
    els.playerStatus.innerHTML = renderStatusHtml(snap.playerStatus);

    const pPct = Math.max(0, Math.min(100, (snap.playerHp / snap.playerMaxHp) * 100));
    els.playerHpFill.style.width = pPct + '%';
    els.playerHpFill.classList.toggle('low-hp', pPct <= 30);
    els.playerHpText.textContent = `체력 ${snap.playerHp} / ${snap.playerMaxHp}`;

    els.btnUndo.disabled = !(isPlayerTurn && snap.stagedPlacements.length === 1);

    const cdR = snap.skillCooldowns.REDRAW;
    els.btnRedraw.disabled = !isPlayerTurn || cdR > 0;
    els.cdRedraw.textContent = cdR > 0 ? `${cdR}턴` : '준비';

    const cdH = snap.skillCooldowns.HEAL;
    const hasDebuff = snap.playerStatus.poison > 0 || snap.playerStatus.burn > 0;
    els.btnHeal.disabled = !isPlayerTurn || cdH > 0 || (snap.playerHp >= snap.playerMaxHp && !hasDebuff);
    els.cdHeal.textContent = cdH > 0 ? `${cdH}턴` : '준비';

    const cdF = snap.skillCooldowns.FIREBALL;
    els.btnFireball.disabled = !isPlayerTurn || cdF > 0;
    els.cdFireball.textContent = cdF > 0 ? `${cdF}턴` : '준비';

    // 5. 손패 4장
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
        btn.setAttribute('aria-label', `손패 ${Poker.formatRank(card.rank)} ${Poker.SUIT_META[card.suit].symbol}`);
        btn.innerHTML = renderCardHtml(card, false);
        btn.addEventListener('click', () => engine.selectHandCard(i));
        slot.appendChild(btn);
      }
      els.handTray.appendChild(slot);
    }

    // 6. 모달
    renderModal(snap);
  }

  // =========================================================================
  // 이벤트 구독 (한국어 연출 & SFX)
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
    else if (name === 'fireball') Audio.fireball();
    else if (name === 'heal') Audio.heal();
    else if (name === 'redraw') Audio.redraw();
    else if (name === 'coin') Audio.coin();
    else if (name === 'victory') Audio.victory();
    else if (name === 'gameOver') Audio.gameOver();
  });

  engine.on('lineScored', (info) => {
    const title = `${info.evaluation.nameKo}! ${info.damage} 피해`;
    const sub = info.bonusLabel || '';
    spawnFloatingCallout(title, sub, info.owner);
    if (info.owner === 'enemy') {
      pulseClass(els.monsterAvatar, 'attack-lunge', 360);
    }
  });

  engine.on('comboTriggered', (info) => {
    const sub = info.bonusLabel
      ? `총 ${info.totalDamage} 피해 (${info.bonusLabel})`
      : `총 ${info.totalDamage} 피해`;
    spawnFloatingCallout(`🔥 ${info.count}연속 콤보!`, sub, info.owner === 'player' ? 'combo' : 'enemy');
  });

  engine.on('damageApplied', (info) => {
    if (info.target === 'monster') {
      pulseClass(els.monsterAvatar, 'hit-shake', 440);
      spawnPopNumber(els.monsterAvatar, `-${info.amount}`, 'damage');
    } else if (info.target === 'player') {
      pulseClass(els.playerDock, 'player-hurt', 440);
      const text = info.amount === 0 && info.blocked > 0 ? '방어!' : `-${info.amount}`;
      spawnPopNumber(els.playerDock, text, info.amount === 0 ? 'heal' : 'hurt');
    }
  });

  engine.on('skillUsed', (info) => {
    if (info.skillId === 'HEAL' || info.skillId === 'REGEN') {
      if (info.amount > 0) spawnPopNumber(els.playerDock, `+${info.amount} 체력`, 'heal');
      if (info.cleansed) spawnFloatingCallout('💚 상태이상 해제', '독·화상 정화 완료', 'system');
    } else if (info.skillId === 'REDRAW') {
      spawnFloatingCallout('🔄 다시 뽑기', '새 손패 4장을 받았습니다', 'system');
    } else if (info.skillId === 'FIREBALL') {
      spawnFloatingCallout('🔥 화염구!', `${info.amount} 마법 피해 + 화상`, 'player');
    }
  });

  engine.on('boardReset', () => {
    Audio.boardReset();
    spawnFloatingCallout('🃏 보드 리셋', '새 덱으로 중앙 3×3 재배치', 'system');
  });

  els.btnUndo.addEventListener('click', () => engine.undoStagedCard());
  els.btnRedraw.addEventListener('click', () => engine.useSkill('REDRAW'));
  els.btnHeal.addEventListener('click', () => engine.useSkill('HEAL'));
  els.btnFireball.addEventListener('click', () => engine.useSkill('FIREBALL'));

  els.btnHelp.addEventListener('click', () => {
    Audio.select();
    renderPaytable(engine.getSnapshot());
    els.paytableOverlay.classList.remove('hidden');
  });

  els.btnClosePaytable.addEventListener('click', () => {
    els.paytableOverlay.classList.add('hidden');
  });

  els.paytableOverlay.addEventListener('click', (e) => {
    if (e.target === els.paytableOverlay) els.paytableOverlay.classList.add('hidden');
  });

  els.btnMute.addEventListener('click', () => {
    const muted = Audio.toggleMute();
    els.btnMute.textContent = muted ? '🔇' : '🔊';
  });

  els.btnRestart.addEventListener('click', () => {
    Audio.select();
    engine.resetToTitle();
  });

  if ('serviceWorker' in navigator && /^https?:$/i.test(window.location.protocol)) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(() => {});
    });
  }

  root.SNP.engine = engine;
  initBoardDom();
  render(engine.getSnapshot());
})(window);
