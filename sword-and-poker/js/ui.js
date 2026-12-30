/**
 * 소드 앤 포커 (정통 메커니즘 에디션) — 모바일 한국어 UI 렌더러
 */
(function (root) {
  'use strict';

  const { Poker, Data, Audio, GameEngine } = root.SNP;
  const {
    PHASES,
    WEAPONS,
    SHIELDS,
    MAGIC_SPELLS,
    SHOP_INN_COST,
    SHOP_HP_UP_COST,
    SHOP_HP_UP_AMOUNT,
    getWeaponLineDamage,
  } = Data;

  const engine = new GameEngine();

  const els = {
    stagePill: document.getElementById('stage-pill'),
    goldPill: document.getElementById('gold-pill'),
    mpPill: document.getElementById('mp-pill'),
    deckPill: document.getElementById('deck-pill'),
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
    lineBeamSvg: document.getElementById('line-beam-svg'),
    fxLayer: document.getElementById('fx-layer'),

    playerDock: document.getElementById('player-dock'),
    weaponSlots: document.getElementById('weapon-slots'),
    shieldChip: document.getElementById('shield-chip'),
    playerStatus: document.getElementById('player-status'),
    playerHpFill: document.getElementById('player-hp-fill'),
    playerHpText: document.getElementById('player-hp-text'),
    normalActionRow: document.getElementById('normal-action-row'),
    confirmActionRow: document.getElementById('confirm-action-row'),
    btnSwap: document.getElementById('btn-swap'),
    btnRedraw: document.getElementById('btn-redraw'),
    btnHeal: document.getElementById('btn-heal'),
    btnLightning: document.getElementById('btn-lightning'),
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
  let activeShopTab = 'weapons';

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
    if (st.poison > 0) out.push(`<span class="status-tag poison">☠️독${st.poison}</span>`);
    if (st.burn > 0) out.push(`<span class="status-tag burn">🔥화상${st.burn}</span>`);
    if (st.stun > 0) out.push(`<span class="status-tag stun">⚡기절</span>`);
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

  function nodeIcon(node) {
    if (node.type === 'boss') return '👑';
    if (node.type === 'shop') return '🏪';
    if (node.type === 'chest') return '🎁';
    if (node.type === 'fountain') return '⛲';
    return '⚔️';
  }

  function renderDungeonMapHtml(snap) {
    const floor = snap.floor;
    const maxRow = Math.max(...floor.nodes.map((n) => n.row));
    let rowsHtml = '';

    for (let r = 0; r <= maxRow; r++) {
      const cols = [null, null, null];
      floor.nodes.filter((n) => n.row === r).forEach((n) => {
        cols[n.col] = n;
      });
      rowsHtml += `<div class="map-row">`;
      for (let c = 0; c < 3; c++) {
        const node = cols[c];
        if (!node) {
          rowsHtml += `<div></div>`;
        } else {
          const isCleared = snap.clearedNodeIds.has(node.id);
          const isAvail = snap.availableNodeIds.has(node.id);
          const cls =
            'map-node-btn' +
            (isAvail ? ' available' : '') +
            (isCleared ? ' cleared' : '') +
            (node.type === 'boss' ? ' boss-node' : '');
          rowsHtml += `
            <button type="button" class="${cls}" data-node-id="${node.id}" ${!isAvail ? 'disabled' : ''}>
              <span class="map-node-icon">${isCleared ? '✅' : nodeIcon(node)}</span>
              <span class="map-node-label">${node.label}</span>
            </button>
          `;
        }
      }
      rowsHtml += `</div>`;
      if (r < maxRow) rowsHtml += `<div class="map-arrow">▼</div>`;
    }

    return `
      <div class="modal-title">🗺️ ${floor.nameKo}</div>
      <div class="shop-header-bar">
        <span>❤️ ${snap.playerHp}/${snap.playerMaxHp}</span>
        <span style="color:#7dd3fc;">💧 ${snap.playerMp}MP</span>
        <span style="color:#fcd34d;">🪙 ${snap.gold}G</span>
      </div>
      <div class="dungeon-map-box">${rowsHtml}</div>
      <div class="modal-sub">
        휴대 무기(${snap.equippedWeapons.length}/3): <strong>${snap.equippedWeapons.map((w) => w.icon + w.shortKo).join(' · ')}</strong><br/>
        장착 방패: <strong>${snap.shield.icon} ${snap.shield.nameKo}</strong>
      </div>
    `;
  }

  function renderShopBodyHtml(snap) {
    if (activeShopTab === 'weapons') {
      return `
        <div class="weapon-list">
          ${WEAPONS.map((w) => {
            const owned = snap.ownedWeapons.has(w.id);
            const equipped = snap.equippedWeapons.some((eq) => eq.id === w.id);
            const canAfford = owned || snap.gold >= w.price;
            const badge = equipped
              ? `<span class="weapon-opt-tag equipped">휴대 중</span>`
              : owned
                ? `<span class="weapon-opt-tag">보유 · 장착</span>`
                : `<span class="weapon-opt-tag price">🪙 ${w.price}G</span>`;
            const hd = w.handDamages;
            return `
              <button type="button" class="weapon-option${equipped ? ' active' : ''}" data-shop-weapon="${w.id}" ${!canAfford ? 'disabled' : ''}>
                <div class="weapon-opt-icon">${w.icon}</div>
                <div class="weapon-opt-body">
                  <div class="weapon-opt-name"><span>${w.nameKo}</span>${badge}</div>
                  <div class="weapon-opt-desc">${w.desc}</div>
                  <div class="weapon-opt-desc" style="color:#fde68a;">원페어 ${hd.ONE_PAIR} · 투페어 ${hd.TWO_PAIR} · 트리플 ${hd.THREE_OF_A_KIND} · 플러시 ${hd.FLUSH}</div>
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
                  <div class="weapon-opt-name"><span>${s.nameKo}</span>${badge}</div>
                  <div class="weapon-opt-desc">${s.desc}</div>
                </div>
              </button>
            `;
          }).join('')}
        </div>
      `;
    }

    const canInn = snap.gold >= SHOP_INN_COST && (snap.playerHp < snap.playerMaxHp || snap.playerMp < snap.playerMaxMp);
    const canHpUp = snap.gold >= SHOP_HP_UP_COST;
    return `
      <div class="weapon-list">
        <button type="button" class="weapon-option" id="btn-shop-inn" ${!canInn ? 'disabled' : ''}>
          <div class="weapon-opt-icon">⛺</div>
          <div class="weapon-opt-body">
            <div class="weapon-opt-name"><span>여관 완전 휴식 (체력·마나 100%)</span><span class="weapon-opt-tag price">🪙 ${SHOP_INN_COST}G</span></div>
            <div class="weapon-opt-desc">체력과 마나를 최대치까지 완전히 회복합니다.</div>
          </div>
        </button>
        <button type="button" class="weapon-option" id="btn-shop-hpup" ${!canHpUp ? 'disabled' : ''}>
          <div class="weapon-opt-icon">❤️</div>
          <div class="weapon-opt-body">
            <div class="weapon-opt-name"><span>생명의 비약 (최대 체력 +${SHOP_HP_UP_AMOUNT})</span><span class="weapon-opt-tag price">🪙 ${SHOP_HP_UP_COST}G</span></div>
            <div class="weapon-opt-desc">최대 체력을 영구적으로 ${SHOP_HP_UP_AMOUNT} 늘리고 즉시 회복합니다.</div>
          </div>
        </button>
      </div>
    `;
  }

  function renderModal(snap) {
    if (snap.phase === PHASES.TITLE) {
      els.overlayModal.classList.remove('hidden');
      els.modalCard.innerHTML = `
        <div class="modal-title">⚔️ 소드 앤 포커</div>
        <div class="modal-sub">정통 5×5 포커 던전 RPG (완전 한글판)</div>
        <div class="feature-list">
          <div>• <strong>2장 배치 미리보기 &amp; 확정:</strong> 족보와 피해를 확인한 뒤 공격</div>
          <div>• <strong>전투 중 무기 3종 스왑:</strong> 족보에 맞는 무기로 실시간 교체</div>
          <div>• <strong>마나 보드 마법:</strong> 보드 카드 맞바꾸기(🔀)·손패교체·치유·번개</div>
          <div>• <strong>4층 분기형 던전 지도:</strong> 전투·보물상자·샘·대장간·보스전</div>
        </div>
        ${snap.hasSavedRun ? `<button type="button" class="resume-btn" id="btn-resume-run">📂 저장된 던전 이어하기</button>` : ''}
        <button type="button" class="primary-btn" id="btn-start-run">새 모험 시작 (철검·도끼 기본 지급)</button>
      `;
      const rBtn = document.getElementById('btn-resume-run');
      if (rBtn) rBtn.addEventListener('click', () => { Audio.select(); engine.resumeSavedRun(); });
      document.getElementById('btn-start-run').addEventListener('click', () => { Audio.select(); engine.startNewRun(); });
      return;
    }

    if (snap.phase === PHASES.DUNGEON_MAP) {
      els.overlayModal.classList.remove('hidden');
      els.modalCard.innerHTML = renderDungeonMapHtml(snap);
      els.modalCard.querySelectorAll('[data-node-id]').forEach((btn) => {
        btn.addEventListener('click', () => engine.enterDungeonNode(btn.dataset.nodeId));
      });
      return;
    }

    if (snap.phase === PHASES.EVENT && snap.eventInfo) {
      els.overlayModal.classList.remove('hidden');
      els.modalCard.innerHTML = `
        <div class="modal-title">${snap.eventInfo.icon} ${snap.eventInfo.title}</div>
        <div class="modal-sub">${snap.eventInfo.desc}</div>
        <button type="button" class="primary-btn" id="btn-close-event">던전 지도로 돌아가기</button>
      `;
      document.getElementById('btn-close-event').addEventListener('click', () => {
        Audio.select();
        engine.closeEventOrShop();
      });
      return;
    }

    if (snap.phase === PHASES.SHOP) {
      els.overlayModal.classList.remove('hidden');
      els.modalCard.innerHTML = `
        <div class="modal-title">🏪 대장간 상점</div>
        <div class="shop-header-bar">
          <span>❤️ ${snap.playerHp}/${snap.playerMaxHp} · 💧${snap.playerMp}</span>
          <span style="color:#fcd34d;">🪙 ${snap.gold}G</span>
        </div>
        <div class="modal-sub" style="font-size:11px;">무기는 최대 3개까지 휴대하여 전투 중 자유롭게 교체할 수 있습니다.</div>
        <div class="shop-tabs">
          <button type="button" class="shop-tab-btn${activeShopTab === 'weapons' ? ' active' : ''}" data-shop-tab="weapons">⚔️ 무기</button>
          <button type="button" class="shop-tab-btn${activeShopTab === 'shields' ? ' active' : ''}" data-shop-tab="shields">🛡️ 방패</button>
          <button type="button" class="shop-tab-btn${activeShopTab === 'inn' ? ' active' : ''}" data-shop-tab="inn">⛺ 여관·강화</button>
        </div>
        ${renderShopBodyHtml(snap)}
        <button type="button" class="primary-btn" id="btn-leave-shop">정비 완료 · 던전 지도로</button>
      `;
      els.modalCard.querySelectorAll('[data-shop-tab]').forEach((b) => {
        b.addEventListener('click', () => { activeShopTab = b.dataset.shopTab; Audio.select(); renderModal(engine.getSnapshot()); });
      });
      els.modalCard.querySelectorAll('[data-shop-weapon]').forEach((b) => {
        b.addEventListener('click', () => engine.buyOrToggleWeapon(b.dataset.shopWeapon));
      });
      els.modalCard.querySelectorAll('[data-shop-shield]').forEach((b) => {
        b.addEventListener('click', () => engine.buyOrEquipShield(b.dataset.shopShield));
      });
      const innBtn = document.getElementById('btn-shop-inn');
      if (innBtn) innBtn.addEventListener('click', () => engine.buyInnRest());
      const hpBtn = document.getElementById('btn-shop-hpup');
      if (hpBtn) hpBtn.addEventListener('click', () => engine.buyMaxHpUp());
      document.getElementById('btn-leave-shop').addEventListener('click', () => {
        Audio.select();
        engine.closeEventOrShop();
      });
      return;
    }

    if (snap.phase === PHASES.BATTLE_VICTORY && snap.battleReward) {
      const r = snap.battleReward;
      els.overlayModal.classList.remove('hidden');
      els.modalCard.innerHTML = `
        <div class="modal-title">${r.isBoss ? '👑 층 보스 격파!' : '🏆 전투 승리!'}</div>
        <div class="modal-sub">
          <strong>${r.monsterName}</strong>을(를) 쓰러뜨렸습니다!<br/>
          전리품: <strong style="color:#fcd34d;">🪙 +${r.goldEarned}G</strong>
          ${r.isBoss && !r.isFinalBoss ? '<br/><strong style="color:#34d399;">다음 층 이동 보너스: 체력 +35 · 마나 +25</strong>' : ''}
        </div>
        <button type="button" class="primary-btn" id="btn-after-battle">
          ${r.isFinalBoss ? '엔딩 보기' : r.isBoss ? '다음 층으로 내려가기' : '던전 지도로 돌아가기'}
        </button>
      `;
      document.getElementById('btn-after-battle').addEventListener('click', () => {
        Audio.select();
        engine.proceedAfterBattleVictory();
      });
      return;
    }

    if (snap.phase === PHASES.VICTORY || snap.phase === PHASES.GAME_OVER) {
      const isWin = snap.phase === PHASES.VICTORY;
      els.overlayModal.classList.remove('hidden');
      const bestHandText = snap.stats.bestHand ? snap.stats.bestHand.nameKo : '-';
      els.modalCard.innerHTML = `
        <div class="modal-title">${isWin ? '👑 심연의 던전 완전 정복!' : '💀 모험 실패'}</div>
        <div class="modal-sub">
          ${
            isWin
              ? '크림슨 드래곤까지 격파하고 전설의 포커 기사가 되었습니다!'
              : `${snap.floorIndex + 1}층 ${snap.monster.nameKo}에게 쓰러졌습니다. 무기 조합과 보드 교체 마법을 활용해 다시 도전하세요!`
          }
        </div>
        <div class="stats-grid">
          <div class="stat-box"><div class="stat-label">승리한 전투</div><div class="stat-value">${snap.stats.battlesWon}회</div></div>
          <div class="stat-box"><div class="stat-label">총 가한 피해</div><div class="stat-value">${snap.stats.totalDamageDealt}</div></div>
          <div class="stat-box"><div class="stat-label">최고 포커 족보</div><div class="stat-value" style="font-size:13px;">${bestHandText}</div></div>
          <div class="stat-box"><div class="stat-label">최대 동시 콤보</div><div class="stat-value">${snap.stats.maxCombo}연속</div></div>
        </div>
        <button type="button" class="primary-btn" id="btn-play-again">타이틀로 돌아가기</button>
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
    els.stagePill.textContent = `${snap.floorIndex + 1}F/${snap.totalFloors}F`;
    els.goldPill.textContent = `🪙 ${snap.gold}G`;
    els.mpPill.textContent = `💧 ${snap.playerMp}MP`;
    els.deckPill.textContent = `덱 ${snap.deckCount}`;

    // 2. 몬스터 HUD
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
    else if (isSwapPhase) els.statusBanner.classList.add('phase-swap');
    else if (isResolvePhase || snap.preview) els.statusBanner.classList.add('phase-resolve');

    // 3. 5x5 보드 & SVG 빔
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

    // Draw SVG beams (either resolving beams or live 2-card preview beams)
    if (snap.activeLines.length > 0) {
      renderLineBeams(snap.activeLines.map((al) => ({ line: al.line, variant: al.owner })));
    } else if (snap.preview && snap.preview.lines.length > 0) {
      renderLineBeams(snap.preview.lines.map((l) => ({ line: l.line, variant: 'preview' })));
    } else {
      renderLineBeams([]);
    }

    // 4. 무기 3슬롯 스왑 & 방패 & 상태이상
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

    els.shieldChip.textContent = `${snap.shield.icon} 방${snap.shield.defense}`;
    els.playerStatus.innerHTML = renderStatusHtml(snap.playerStatus);

    // 5. 체력 / 마법 버튼 OR 2장 배치 공격 확정 바
    const pPct = Math.max(0, Math.min(100, (snap.playerHp / snap.playerMaxHp) * 100));
    els.playerHpFill.style.width = pPct + '%';
    els.playerHpFill.classList.toggle('low-hp', pPct <= 30);
    els.playerHpText.textContent = `체력 ${snap.playerHp} / ${snap.playerMaxHp}`;

    const showConfirm = isPlayerTurn && snap.stagedPlacements.length === 2;
    els.normalActionRow.classList.toggle('hidden', showConfirm);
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
    } else {
      els.btnSwap.classList.toggle('active-mode', isSwapPhase);
      els.btnSwap.disabled = !(isSwapPhase || (isPlayerTurn && snap.playerMp >= MAGIC_SPELLS.SWAP_BOARD.mpCost));
      els.btnRedraw.disabled = !isPlayerTurn || snap.playerMp < MAGIC_SPELLS.REDRAW.mpCost;
      const hasDebuff = snap.playerStatus.poison > 0 || snap.playerStatus.burn > 0;
      els.btnHeal.disabled =
        !isPlayerTurn ||
        snap.playerMp < MAGIC_SPELLS.HEAL.mpCost ||
        (snap.playerHp >= snap.playerMaxHp && !hasDebuff);
      els.btnLightning.disabled = !isPlayerTurn || snap.playerMp < MAGIC_SPELLS.LIGHTNING.mpCost;
    }

    // 6. 손패 4장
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

    // 7. 모달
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
      const txt = info.amount === 0 && info.blocked > 0 ? '완벽 방어!' : `-${info.amount}`;
      spawnPopNumber(els.playerDock, txt, info.amount === 0 ? 'heal' : 'hurt');
    }
  });

  engine.on('skillUsed', (info) => {
    if (info.skillId === 'HEAL' || info.skillId === 'REGEN' || info.skillId === 'LIFESTEAL') {
      if (info.amount > 0) spawnPopNumber(els.playerDock, `+${info.amount}`, 'heal');
    } else if (info.skillId === 'SWAP_BOARD') {
      spawnFloatingCallout('🔀 보드 카드 교체!', '카드 위치가 바뀌었습니다', 'system');
    } else if (info.skillId === 'REDRAW') {
      spawnFloatingCallout('🔄 손패 교체', '새 카드 4장을 받았습니다', 'system');
    } else if (info.skillId === 'LIGHTNING') {
      spawnFloatingCallout('⚡ 번개 낙하!', info.stunned ? `${info.amount} 피해 + 적 기절!` : `${info.amount} 고정 피해`, 'player');
    }
  });

  engine.on('stunSkipped', (info) => {
    spawnFloatingCallout('⚡ 기절!', `${info.monsterName} 턴 스킵`, 'system');
  });

  engine.on('boardReset', () => {
    Audio.boardReset();
    spawnFloatingCallout('🃏 보드 리셋', '새 덱으로 중앙 3×3 재배치', 'system');
  });

  // 버튼 바인딩
  els.btnSwap.addEventListener('click', () => engine.castMagic('SWAP_BOARD'));
  els.btnRedraw.addEventListener('click', () => engine.castMagic('REDRAW'));
  els.btnHeal.addEventListener('click', () => engine.castMagic('HEAL'));
  els.btnLightning.addEventListener('click', () => engine.castMagic('LIGHTNING'));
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
