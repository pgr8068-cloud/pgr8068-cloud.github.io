/**
 * 소드 앤 포커 (오리지널 확장판) — 턴 상태 머신 & RPG 엔진
 * FSM:
 *   TITLE -> PLAYER_TURN -> RESOLVING_PLAYER -> ENEMY_TURN -> RESOLVING_ENEMY
 *         -> (STAGE_CLEAR [상점/정비] | VICTORY | GAME_OVER)
 */
(function (root) {
  'use strict';

  const isNode = typeof module !== 'undefined' && module.exports;
  const Poker = isNode ? require('./poker.js') : root.SNP.Poker;
  const Data = isNode ? require('./data.js') : root.SNP.Data;
  const AI = isNode ? require('./ai.js') : root.SNP.AI;

  const {
    PHASES,
    SKILLS,
    MONSTERS,
    PLAYER_BASE_MAX_HP,
    STAGE_CLEAR_HEAL,
    SHOP_INN_COST,
    SHOP_HP_UP_COST,
    SHOP_HP_UP_AMOUNT,
    STATUS_TICK_DAMAGE,
    getWeaponById,
    getShieldById,
  } = Data;

  const SAVE_KEY = 'snp_kr_rpg_save_v2';

  function createEmptyBoard() {
    return Array.from({ length: 5 }, () => Array(5).fill(null));
  }

  function safeStorage() {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        return window.localStorage;
      }
    } catch (_) {}
    return null;
  }

  class GameEngine {
    constructor(options) {
      this.options = options || {};
      this.listeners = Object.create(null);
      this.runToken = 0;
      this.timing = Object.assign(
        {
          playerPreResolveMs: 180,
          lineHighlightMs: 650,
          comboPauseMs: 420,
          noLinePauseMs: 360,
          enemyThinkMs: 400,
          enemyBetweenCardsMs: 420,
          boardResetMs: 700,
          statusTickMs: 340,
        },
        this.options.timing || {}
      );

      this.resetToTitle();
    }

    on(event, handler) {
      if (!this.listeners[event]) this.listeners[event] = [];
      this.listeners[event].push(handler);
      return () => {
        this.listeners[event] = this.listeners[event].filter((h) => h !== handler);
      };
    }

    emit(event, payload) {
      const list = this.listeners[event];
      if (!list) return;
      for (let i = 0; i < list.length; i++) {
        list[i](payload, this.getSnapshot());
      }
    }

    delay(ms) {
      if (ms <= 0) return Promise.resolve();
      return new Promise((resolve) => setTimeout(resolve, ms));
    }

    // =========================================================================
    // Save / Resume (localStorage)
    // =========================================================================

    hasSavedRun() {
      const st = safeStorage();
      if (!st) return false;
      try {
        const raw = st.getItem(SAVE_KEY);
        if (!raw) return false;
        const data = JSON.parse(raw);
        return Boolean(data && typeof data.stageIndex === 'number' && data.playerHp > 0);
      } catch (_) {
        return false;
      }
    }

    saveProgress() {
      const st = safeStorage();
      if (!st) return;
      const s = this.state;
      if (
        s.phase === PHASES.TITLE ||
        s.phase === PHASES.VICTORY ||
        s.phase === PHASES.GAME_OVER
      ) {
        return;
      }
      try {
        const payload = {
          stageIndex: s.stageIndex,
          inShop: s.phase === PHASES.STAGE_CLEAR,
          playerHp: s.playerHp,
          playerMaxHp: s.playerMaxHp,
          gold: s.gold,
          weaponId: s.weaponId,
          shieldId: s.shieldId,
          ownedWeapons: Array.from(s.ownedWeapons),
          ownedShields: Array.from(s.ownedShields),
          stats: s.stats,
        };
        st.setItem(SAVE_KEY, JSON.stringify(payload));
      } catch (_) {}
    }

    clearSavedRun() {
      const st = safeStorage();
      if (!st) return;
      try {
        st.removeItem(SAVE_KEY);
      } catch (_) {}
    }

    resumeSavedRun() {
      const st = safeStorage();
      if (!st) return false;
      try {
        const raw = st.getItem(SAVE_KEY);
        if (!raw) return false;
        const saved = JSON.parse(raw);
        this.runToken++;
        this.state.playerHp = Math.max(1, saved.playerHp);
        this.state.playerMaxHp = Math.max(PLAYER_BASE_MAX_HP, saved.playerMaxHp || PLAYER_BASE_MAX_HP);
        this.state.gold = saved.gold || 0;
        this.state.weaponId = getWeaponById(saved.weaponId).id;
        this.state.shieldId = getShieldById(saved.shieldId).id;
        this.state.ownedWeapons = new Set(saved.ownedWeapons || [this.state.weaponId]);
        this.state.ownedShields = new Set(saved.ownedShields || [this.state.shieldId]);
        this.state.stats = Object.assign(
          { totalDamageDealt: 0, totalLinesCompleted: 0, bestHand: null, maxCombo: 0, turnsPlayed: 0 },
          saved.stats || {}
        );

        const nextStage = saved.inShop
          ? Math.min(MONSTERS.length - 1, saved.stageIndex + 1)
          : Math.min(MONSTERS.length - 1, saved.stageIndex);

        if (saved.inShop) {
          this.state.stageIndex = saved.stageIndex;
          this.state.monster = MONSTERS[saved.stageIndex];
          this.state.monsterHp = 0;
          this.state.phase = PHASES.STAGE_CLEAR;
          this.state.statusMessage = '던전 상점에서 장비를 정비하세요';
          this.emit('stateChange');
        } else {
          this.setupStage(nextStage);
        }
        return true;
      } catch (_) {
        return false;
      }
    }

    // =========================================================================
    // Initialization & Stage Flow
    // =========================================================================

    resetToTitle() {
      this.runToken++;
      const starters = Data.WEAPONS.filter((w) => w.starter).map((w) => w.id);
      this.state = {
        phase: PHASES.TITLE,
        stageIndex: 0,
        monster: MONSTERS[0],
        monsterHp: MONSTERS[0].maxHp,
        playerHp: PLAYER_BASE_MAX_HP,
        playerMaxHp: PLAYER_BASE_MAX_HP,
        gold: 0,
        lastGoldEarned: 0,
        weaponId: Data.WEAPONS[0].id,
        shieldId: Data.SHIELDS[0].id,
        ownedWeapons: new Set(starters),
        ownedShields: new Set([Data.SHIELDS[0].id]),
        playerStatus: { poison: 0, burn: 0 },
        monsterStatus: { poison: 0, burn: 0 },
        board: createEmptyBoard(),
        scoredLines: new Set(),
        deck: [],
        discardPile: [],
        playerHand: [],
        enemyHand: [],
        selectedHandIndex: null,
        stagedPlacements: [],
        recentEnemyCells: [],
        highlightedLineCells: new Set(),
        highlightOwner: null,
        skillCooldowns: { REDRAW: 0, HEAL: 0, FIREBALL: 0 },
        turnNumber: 1,
        statusMessage: '초기 무기를 고르고 던전에 입장하세요!',
        stats: {
          totalDamageDealt: 0,
          totalLinesCompleted: 0,
          bestHand: null,
          maxCombo: 0,
          turnsPlayed: 0,
        },
      };
      this.emit('stateChange');
    }

    getSnapshot() {
      const s = this.state;
      return {
        phase: s.phase,
        stageIndex: s.stageIndex,
        totalStages: MONSTERS.length,
        monster: s.monster,
        monsterHp: s.monsterHp,
        playerHp: s.playerHp,
        playerMaxHp: s.playerMaxHp,
        gold: s.gold,
        lastGoldEarned: s.lastGoldEarned,
        weapon: getWeaponById(s.weaponId),
        weaponId: s.weaponId,
        shield: getShieldById(s.shieldId),
        shieldId: s.shieldId,
        ownedWeapons: new Set(s.ownedWeapons),
        ownedShields: new Set(s.ownedShields),
        playerStatus: Object.assign({}, s.playerStatus),
        monsterStatus: Object.assign({}, s.monsterStatus),
        board: s.board,
        scoredLines: s.scoredLines,
        deckCount: s.deck.length,
        playerHand: s.playerHand,
        enemyHandCount: s.enemyHand.length,
        selectedHandIndex: s.selectedHandIndex,
        stagedPlacements: s.stagedPlacements,
        recentEnemyCells: s.recentEnemyCells,
        highlightedLineCells: s.highlightedLineCells,
        highlightOwner: s.highlightOwner,
        skillCooldowns: Object.assign({}, s.skillCooldowns),
        turnNumber: s.turnNumber,
        statusMessage: s.statusMessage,
        matchPointCells: Poker.getMatchPointCells(s.board, s.scoredLines),
        hasSavedRun: this.hasSavedRun(),
        stats: Object.assign({}, s.stats),
      };
    }

    setWeapon(weaponId) {
      const weapon = getWeaponById(weaponId);
      if (this.state.ownedWeapons.has(weapon.id)) {
        this.state.weaponId = weapon.id;
        this.emit('stateChange');
      }
    }

    startNewRun(weaponId) {
      this.runToken++;
      this.clearSavedRun();
      const starters = Data.WEAPONS.filter((w) => w.starter).map((w) => w.id);
      this.state.ownedWeapons = new Set(starters);
      this.state.ownedShields = new Set([Data.SHIELDS[0].id]);
      this.state.weaponId = weaponId ? getWeaponById(weaponId).id : Data.WEAPONS[0].id;
      this.state.shieldId = Data.SHIELDS[0].id;
      this.state.playerMaxHp = PLAYER_BASE_MAX_HP;
      this.state.playerHp = PLAYER_BASE_MAX_HP;
      this.state.gold = 0;
      this.state.lastGoldEarned = 0;
      this.state.stageIndex = 0;
      this.state.stats = {
        totalDamageDealt: 0,
        totalLinesCompleted: 0,
        bestHand: null,
        maxCombo: 0,
        turnsPlayed: 0,
      };
      this.setupStage(0);
    }

    // =========================================================================
    // Shop Actions (Only during STAGE_CLEAR)
    // =========================================================================

    buyOrEquipWeapon(weaponId) {
      if (this.state.phase !== PHASES.STAGE_CLEAR) return false;
      const weapon = getWeaponById(weaponId);
      if (this.state.ownedWeapons.has(weapon.id)) {
        this.state.weaponId = weapon.id;
        this.emit('sfx', 'select');
        this.saveProgress();
        this.emit('stateChange');
        return true;
      }
      if (this.state.gold < weapon.price) return false;
      this.state.gold -= weapon.price;
      this.state.ownedWeapons.add(weapon.id);
      this.state.weaponId = weapon.id;
      this.emit('sfx', 'coin');
      this.saveProgress();
      this.emit('stateChange');
      return true;
    }

    buyOrEquipShield(shieldId) {
      if (this.state.phase !== PHASES.STAGE_CLEAR) return false;
      const shield = getShieldById(shieldId);
      if (this.state.ownedShields.has(shield.id)) {
        this.state.shieldId = shield.id;
        this.emit('sfx', 'select');
        this.saveProgress();
        this.emit('stateChange');
        return true;
      }
      if (this.state.gold < shield.price) return false;
      this.state.gold -= shield.price;
      this.state.ownedShields.add(shield.id);
      this.state.shieldId = shield.id;
      this.emit('sfx', 'coin');
      this.saveProgress();
      this.emit('stateChange');
      return true;
    }

    buyInnRest() {
      if (this.state.phase !== PHASES.STAGE_CLEAR) return false;
      if (this.state.gold < SHOP_INN_COST) return false;
      if (this.state.playerHp >= this.state.playerMaxHp) return false;
      this.state.gold -= SHOP_INN_COST;
      this.state.playerHp = this.state.playerMaxHp;
      this.emit('sfx', 'heal');
      this.saveProgress();
      this.emit('stateChange');
      return true;
    }

    buyMaxHpUp() {
      if (this.state.phase !== PHASES.STAGE_CLEAR) return false;
      if (this.state.gold < SHOP_HP_UP_COST) return false;
      this.state.gold -= SHOP_HP_UP_COST;
      this.state.playerMaxHp += SHOP_HP_UP_AMOUNT;
      this.state.playerHp = Math.min(this.state.playerMaxHp, this.state.playerHp + SHOP_HP_UP_AMOUNT);
      this.emit('sfx', 'coin');
      this.saveProgress();
      this.emit('stateChange');
      return true;
    }

    proceedToNextStage(newWeaponId) {
      if (this.state.phase !== PHASES.STAGE_CLEAR) return;
      if (newWeaponId && this.state.ownedWeapons.has(newWeaponId)) {
        this.state.weaponId = newWeaponId;
      }
      const nextStage = this.state.stageIndex + 1;
      if (nextStage >= MONSTERS.length) {
        this.state.phase = PHASES.VICTORY;
        this.clearSavedRun();
        this.emit('stateChange');
        return;
      }
      this.setupStage(nextStage);
    }

    setupStage(stageIndex) {
      this.runToken++;
      const monster = MONSTERS[stageIndex];
      const freshDeck = Poker.shuffleDeck(Poker.createDeck());

      const board = createEmptyBoard();
      for (let r = 1; r <= 3; r++) {
        for (let c = 1; c <= 3; c++) {
          board[r][c] = freshDeck.pop();
        }
      }

      const playerHand = [freshDeck.pop(), freshDeck.pop(), freshDeck.pop(), freshDeck.pop()];
      const enemyHand = [freshDeck.pop(), freshDeck.pop(), freshDeck.pop(), freshDeck.pop()];

      this.state.stageIndex = stageIndex;
      this.state.monster = monster;
      this.state.monsterHp = monster.maxHp;
      this.state.playerStatus = { poison: 0, burn: 0 };
      this.state.monsterStatus = { poison: 0, burn: 0 };
      this.state.board = board;
      this.state.scoredLines = new Set();
      this.state.deck = freshDeck;
      this.state.discardPile = [];
      this.state.playerHand = playerHand;
      this.state.enemyHand = enemyHand;
      this.state.selectedHandIndex = null;
      this.state.stagedPlacements = [];
      this.state.recentEnemyCells = [];
      this.state.highlightedLineCells = new Set();
      this.state.highlightOwner = null;
      this.state.skillCooldowns = { REDRAW: 0, HEAL: 0, FIREBALL: 0 };
      this.state.turnNumber = 1;
      this.state.phase = PHASES.PLAYER_TURN;
      this.state.statusMessage = `${monster.floor}층 진입! 카드 2장을 빈 칸에 배치하세요`;

      this.saveProgress();
      this.emit('stageStart', { monster, stageIndex });
      this.emit('stateChange');
    }

    drawCards(count) {
      const drawn = [];
      for (let i = 0; i < count; i++) {
        if (this.state.deck.length === 0) {
          this.refillDeckSafely();
        }
        if (this.state.deck.length > 0) {
          drawn.push(this.state.deck.pop());
        }
      }
      return drawn;
    }

    refillDeckSafely() {
      if (this.state.discardPile.length > 0) {
        this.state.deck = Poker.shuffleDeck(this.state.discardPile);
        this.state.discardPile = [];
        return;
      }
      const inPlay = [];
      for (let r = 0; r < 5; r++) {
        for (let c = 0; c < 5; c++) {
          if (this.state.board[r][c]) inPlay.push(this.state.board[r][c]);
        }
      }
      this.state.playerHand.forEach((c) => inPlay.push(c));
      this.state.enemyHand.forEach((c) => inPlay.push(c));
      this.state.deck = Poker.shuffleDeck(Poker.createDeck(inPlay));
    }

    isBoardFull() {
      for (let r = 0; r < 5; r++) {
        for (let c = 0; c < 5; c++) {
          if (!this.state.board[r][c]) return false;
        }
      }
      return true;
    }

    async resetBoardIfFull(token) {
      if (!this.isBoardFull()) return false;

      this.state.statusMessage = '보드 25칸 완성! 새 덱으로 중앙 3×3 리셋';
      this.emit('boardReset');
      this.emit('stateChange');

      await this.delay(this.timing.boardResetMs);
      if (token !== this.runToken) return false;

      const heldCards = this.state.playerHand.concat(this.state.enemyHand);
      const freshDeck = Poker.shuffleDeck(Poker.createDeck(heldCards));
      const newBoard = createEmptyBoard();

      for (let r = 1; r <= 3; r++) {
        for (let c = 1; c <= 3; c++) {
          newBoard[r][c] = freshDeck.pop();
        }
      }

      this.state.board = newBoard;
      this.state.scoredLines = new Set();
      this.state.deck = freshDeck;
      this.state.discardPile = [];
      this.state.recentEnemyCells = [];
      this.state.highlightedLineCells = new Set();
      this.emit('stateChange');
      return true;
    }

    handleMonsterDefeated() {
      const reward = this.state.monster.goldReward;
      this.state.gold += reward;
      this.state.lastGoldEarned = reward;
      this.state.stagedPlacements = [];
      this.state.highlightedLineCells = new Set();
      this.state.highlightOwner = null;

      if (this.state.stageIndex >= MONSTERS.length - 1) {
        this.state.phase = PHASES.VICTORY;
        this.state.statusMessage = '던전 7층 정복! 최종 승리!';
        this.clearSavedRun();
        this.emit('sfx', 'victory');
      } else {
        // Apply immediate stage-clear rest heal so player sees real HP in shop
        this.state.playerHp = Math.min(this.state.playerMaxHp, this.state.playerHp + STAGE_CLEAR_HEAL);
        this.state.phase = PHASES.STAGE_CLEAR;
        this.state.statusMessage = `${this.state.monster.nameKo} 처치! +${reward}G 획득`;
        this.saveProgress();
        this.emit('sfx', 'victory');
      }
      this.emit('stateChange');
    }

    // =========================================================================
    // Player Input Actions (Strictly guarded by PHASES.PLAYER_TURN)
    // =========================================================================

    selectHandCard(handIndex) {
      if (this.state.phase !== PHASES.PLAYER_TURN) return false;
      if (handIndex < 0 || handIndex >= this.state.playerHand.length) return false;

      if (this.state.selectedHandIndex === handIndex) {
        this.state.selectedHandIndex = null;
      } else {
        this.state.selectedHandIndex = handIndex;
        this.emit('sfx', 'select');
      }
      this.emit('stateChange');
      return true;
    }

    handleBoardCellTap(r, c) {
      if (this.state.phase !== PHASES.PLAYER_TURN) return false;
      if (r < 0 || r >= 5 || c < 0 || c >= 5) return false;

      if (this.state.stagedPlacements.length === 1) {
        const first = this.state.stagedPlacements[0];
        if (first.r === r && first.c === c) {
          return this.undoStagedCard();
        }
      }

      if (this.state.board[r][c] !== null) return false;
      if (this.state.selectedHandIndex === null) {
        this.state.statusMessage = '먼저 아래 손패에서 카드를 탭해 선택하세요!';
        this.emit('stateChange');
        return false;
      }
      if (this.state.stagedPlacements.length >= 2) return false;

      const idx = this.state.selectedHandIndex;
      const card = this.state.playerHand.splice(idx, 1)[0];
      this.state.board[r][c] = card;
      this.state.stagedPlacements.push({ card, r, c, originalHandIndex: idx });
      this.state.selectedHandIndex = null;
      this.state.recentEnemyCells = [];

      this.emit('sfx', 'place');

      if (this.state.stagedPlacements.length === 1) {
        this.state.statusMessage = '1/2장 배치됨 — 1장 더 놓거나 방금 둔 카드를 탭해 취소';
        this.emit('stateChange');
        return true;
      }

      this.state.phase = PHASES.RESOLVING_PLAYER;
      this.state.statusMessage = '포커 족보 판정 중...';
      this.emit('stateChange');
      this.resolvePlayerTurn(this.runToken);
      return true;
    }

    undoStagedCard() {
      if (this.state.phase !== PHASES.PLAYER_TURN) return false;
      if (this.state.stagedPlacements.length !== 1) return false;

      const staged = this.state.stagedPlacements.pop();
      this.state.board[staged.r][staged.c] = null;
      const insertAt = Math.min(staged.originalHandIndex, this.state.playerHand.length);
      this.state.playerHand.splice(insertAt, 0, staged.card);
      this.state.selectedHandIndex = insertAt;
      this.state.statusMessage = '배치 취소됨 — 다른 칸을 선택하세요';
      this.emit('sfx', 'undo');
      this.emit('stateChange');
      return true;
    }

    useSkill(skillId) {
      if (this.state.phase !== PHASES.PLAYER_TURN) return false;

      if (skillId === 'REDRAW') {
        if (this.state.skillCooldowns.REDRAW > 0) return false;
        if (this.state.stagedPlacements.length === 1) {
          const staged = this.state.stagedPlacements.pop();
          this.state.board[staged.r][staged.c] = null;
          this.state.playerHand.push(staged.card);
        }
        while (this.state.playerHand.length > 0) {
          this.state.discardPile.push(this.state.playerHand.pop());
        }
        this.state.playerHand = this.drawCards(4);
        this.state.selectedHandIndex = null;
        this.state.skillCooldowns.REDRAW = SKILLS.REDRAW.cooldown;
        this.state.statusMessage = '다시 뽑기! 새 손패 4장을 받았습니다';
        this.emit('skillUsed', { skillId: 'REDRAW' });
        this.emit('sfx', 'redraw');
        this.emit('stateChange');
        return true;
      }

      if (skillId === 'HEAL') {
        if (this.state.skillCooldowns.HEAL > 0) return false;
        const hasDebuff = this.state.playerStatus.poison > 0 || this.state.playerStatus.burn > 0;
        if (this.state.playerHp >= this.state.playerMaxHp && !hasDebuff) {
          this.state.statusMessage = 'HP가 가득 차 있고 상태이상도 없습니다!';
          this.emit('stateChange');
          return false;
        }
        const before = this.state.playerHp;
        this.state.playerHp = Math.min(this.state.playerMaxHp, this.state.playerHp + SKILLS.HEAL.healAmount);
        const healed = this.state.playerHp - before;
        this.state.playerStatus.poison = 0;
        this.state.playerStatus.burn = 0;
        this.state.skillCooldowns.HEAL = SKILLS.HEAL.cooldown;
        this.state.statusMessage = hasDebuff
          ? `치유 마법! HP +${healed} 회복 및 상태이상 해제`
          : `치유 마법! HP +${healed} 회복`;
        this.emit('skillUsed', { skillId: 'HEAL', amount: healed, cleansed: hasDebuff });
        this.emit('sfx', 'heal');
        this.emit('stateChange');
        return true;
      }

      if (skillId === 'FIREBALL') {
        if (this.state.skillCooldowns.FIREBALL > 0) return false;
        const dmg = SKILLS.FIREBALL.damage;
        this.state.skillCooldowns.FIREBALL = SKILLS.FIREBALL.cooldown;
        this.state.monsterHp = Math.max(0, this.state.monsterHp - dmg);
        this.state.monsterStatus.burn = Math.max(
          this.state.monsterStatus.burn,
          SKILLS.FIREBALL.burnTurns
        );
        this.state.stats.totalDamageDealt += dmg;
        this.state.statusMessage = `화염구 발사! ${dmg} 마법 피해 + 화상 ${SKILLS.FIREBALL.burnTurns}턴`;
        this.emit('skillUsed', { skillId: 'FIREBALL', amount: dmg });
        this.emit('damageApplied', { target: 'monster', amount: dmg });
        this.emit('sfx', 'fireball');

        if (this.state.monsterHp <= 0) {
          this.handleMonsterDefeated();
        } else {
          this.emit('stateChange');
        }
        return true;
      }

      return false;
    }

    // =========================================================================
    // Turn Resolution Pipelines
    // =========================================================================

    async applyStatusTick(target, token) {
      const statusObj = target === 'monster' ? this.state.monsterStatus : this.state.playerStatus;
      const effects = [];
      if (statusObj.poison > 0) {
        statusObj.poison--;
        effects.push({ type: 'poison', label: '독 피해' });
      }
      if (statusObj.burn > 0) {
        statusObj.burn--;
        effects.push({ type: 'burn', label: '화상 피해' });
      }
      if (effects.length === 0) return;

      const totalTick = effects.length * STATUS_TICK_DAMAGE;
      const summary = effects.map((e) => e.label).join('·');

      if (target === 'monster') {
        this.state.monsterHp = Math.max(0, this.state.monsterHp - totalTick);
        this.state.stats.totalDamageDealt += totalTick;
        this.state.statusMessage = `${this.state.monster.nameKo} ${summary}! -${totalTick}`;
        this.emit('damageApplied', { target: 'monster', amount: totalTick });
      } else {
        this.state.playerHp = Math.max(0, this.state.playerHp - totalTick);
        this.state.statusMessage = `상태이상 ${summary}! -${totalTick}`;
        this.emit('damageApplied', { target: 'player', amount: totalTick });
      }
      this.emit('stateChange');
      await this.delay(this.timing.statusTickMs);
      if (token !== this.runToken) return;
    }

    async resolvePlayerTurn(token) {
      await this.delay(this.timing.playerPreResolveMs);
      if (token !== this.runToken) return;

      this.state.stats.turnsPlayed++;
      const completed = Poker.findNewlyCompletedLines(this.state.board, this.state.scoredLines);
      const weapon = getWeaponById(this.state.weaponId);

      let totalDamage = 0;

      if (completed.length > 0) {
        const lineResults = completed.map((item) => {
          this.state.scoredLines.add(item.line.id);
          const weaponBonus = weapon.applyLineBonus(item.evaluation);
          const statusProc = weapon.inflictStatus ? weapon.inflictStatus(item.evaluation) : null;
          return {
            line: item.line,
            evaluation: item.evaluation,
            damage: weaponBonus.damage,
            bonusLabel: weaponBonus.label,
            statusProc,
          };
        });

        this.state.stats.totalLinesCompleted += lineResults.length;
        if (lineResults.length > this.state.stats.maxCombo) {
          this.state.stats.maxCombo = lineResults.length;
        }

        for (let i = 0; i < lineResults.length; i++) {
          const lr = lineResults[i];
          totalDamage += lr.damage;

          if (lr.statusProc) {
            this.state.monsterStatus[lr.statusProc.type] = Math.max(
              this.state.monsterStatus[lr.statusProc.type],
              lr.statusProc.turns
            );
          }

          if (
            !this.state.stats.bestHand ||
            lr.evaluation.rankLevel > this.state.stats.bestHand.rankLevel
          ) {
            this.state.stats.bestHand = lr.evaluation;
          }

          this.state.highlightedLineCells = new Set(
            lr.line.cells.map((cell) => cell.r + ',' + cell.c)
          );
          this.state.highlightOwner = 'player';
          this.state.statusMessage = `${lr.evaluation.nameKo}! ${lr.damage} 피해`;

          this.emit('lineScored', {
            owner: 'player',
            line: lr.line,
            evaluation: lr.evaluation,
            damage: lr.damage,
            bonusLabel: lr.bonusLabel,
            index: i,
            totalLines: lineResults.length,
          });
          this.emit('sfx', { type: 'attack', rankLevel: lr.evaluation.rankLevel });
          this.emit('stateChange');

          await this.delay(this.timing.lineHighlightMs);
          if (token !== this.runToken) return;
        }

        if (lineResults.length >= 2) {
          const comboBonus = weapon.applyComboBonus(lineResults.length);
          totalDamage += comboBonus.bonus;
          this.state.statusMessage = `${lineResults.length}연속 콤보! 총 ${totalDamage} 피해`;
          this.emit('comboTriggered', {
            owner: 'player',
            count: lineResults.length,
            totalDamage,
            bonusLabel: comboBonus.label,
          });
          this.emit('sfx', 'combo');
          this.emit('stateChange');
          await this.delay(this.timing.comboPauseMs);
          if (token !== this.runToken) return;
        }

        // Apply monster armor reduction (minimum 1 damage)
        const armor = this.state.monster.armor || 0;
        const finalDamage = Math.max(1, totalDamage - armor);
        this.state.monsterHp = Math.max(0, this.state.monsterHp - finalDamage);
        this.state.stats.totalDamageDealt += finalDamage;
        this.emit('damageApplied', { target: 'monster', amount: finalDamage, blocked: Math.min(armor, totalDamage - 1) });
      } else {
        this.state.statusMessage = '완성된 5장 줄 없음 — 턴 종료';
        this.emit('stateChange');
        await this.delay(this.timing.noLinePauseMs);
        if (token !== this.runToken) return;
      }

      this.state.stagedPlacements = [];
      this.state.highlightedLineCells = new Set();
      this.state.highlightOwner = null;

      if (this.state.monsterHp <= 0) {
        this.handleMonsterDefeated();
        return;
      }

      // Tick monster status effects (poison/burn)
      await this.applyStatusTick('monster', token);
      if (token !== this.runToken) return;
      if (this.state.monsterHp <= 0) {
        this.handleMonsterDefeated();
        return;
      }

      const need = Math.max(0, 4 - this.state.playerHand.length);
      if (need > 0) {
        this.state.playerHand = this.state.playerHand.concat(this.drawCards(need));
      }

      await this.resetBoardIfFull(token);
      if (token !== this.runToken) return;

      this.state.phase = PHASES.ENEMY_TURN;
      this.state.statusMessage = `${this.state.monster.nameKo}의 턴...`;
      this.emit('stateChange');
      this.runEnemyTurn(token);
    }

    async runEnemyTurn(token) {
      await this.delay(this.timing.enemyThinkMs);
      if (token !== this.runToken) return;

      if (this.state.enemyHand.length < 2) {
        this.state.enemyHand = this.state.enemyHand.concat(
          this.drawCards(4 - this.state.enemyHand.length)
        );
      }

      const move = AI.chooseEnemyMove(
        this.state.board,
        this.state.enemyHand,
        this.state.scoredLines,
        this.state.monster.atkMultiplier
      );

      if (!move || move.placements.length < 2) {
        await this.resetBoardIfFull(token);
        if (token !== this.runToken) return;
        this.beginNextPlayerTurn();
        return;
      }

      const [p1, p2] = move.placements;
      const indicesDesc = [p1.handIndex, p2.handIndex].sort((a, b) => b - a);
      indicesDesc.forEach((idx) => this.state.enemyHand.splice(idx, 1));

      this.state.board[p1.r][p1.c] = p1.card;
      this.state.recentEnemyCells = [{ r: p1.r, c: p1.c }];
      this.state.statusMessage = `${this.state.monster.nameKo} 카드 배치 중 (1/2)...`;
      this.emit('sfx', 'place');
      this.emit('stateChange');

      await this.delay(this.timing.enemyBetweenCardsMs);
      if (token !== this.runToken) return;

      this.state.board[p2.r][p2.c] = p2.card;
      this.state.recentEnemyCells = [
        { r: p1.r, c: p1.c },
        { r: p2.r, c: p2.c },
      ];
      this.state.phase = PHASES.RESOLVING_ENEMY;
      this.state.statusMessage = `${this.state.monster.nameKo} 족보 판정 중...`;
      this.emit('sfx', 'place');
      this.emit('stateChange');

      await this.delay(this.timing.playerPreResolveMs);
      if (token !== this.runToken) return;

      const completed = Poker.findNewlyCompletedLines(this.state.board, this.state.scoredLines);
      let rawEnemyDamage = 0;
      const mult = this.state.monster.atkMultiplier;
      const shield = getShieldById(this.state.shieldId);

      if (completed.length > 0) {
        for (let i = 0; i < completed.length; i++) {
          const item = completed[i];
          this.state.scoredLines.add(item.line.id);
          const dmg = Math.max(1, Math.round(item.evaluation.baseDamage * mult));
          rawEnemyDamage += dmg;

          this.state.highlightedLineCells = new Set(
            item.line.cells.map((cell) => cell.r + ',' + cell.c)
          );
          this.state.highlightOwner = 'enemy';
          this.state.statusMessage = `적 공격! ${item.evaluation.nameKo} (${dmg} 피해)`;

          this.emit('lineScored', {
            owner: 'enemy',
            line: item.line,
            evaluation: item.evaluation,
            damage: dmg,
            bonusLabel: mult !== 1 ? `공격 배율 x${mult}` : null,
            index: i,
            totalLines: completed.length,
          });
          this.emit('sfx', 'enemyHit');
          this.emit('stateChange');

          await this.delay(this.timing.lineHighlightMs);
          if (token !== this.runToken) return;
        }

        if (completed.length >= 2) {
          this.state.statusMessage = `적 ${completed.length}연속 콤보!`;
          this.emit('comboTriggered', {
            owner: 'enemy',
            count: completed.length,
            totalDamage: rawEnemyDamage,
            bonusLabel: null,
          });
          this.emit('stateChange');
          await this.delay(this.timing.comboPauseMs);
          if (token !== this.runToken) return;
        }

        // Apply player shield defense
        const blocked = Math.min(rawEnemyDamage, shield.defense);
        const netDamage = Math.max(0, rawEnemyDamage - shield.defense);
        this.state.playerHp = Math.max(0, this.state.playerHp - netDamage);
        this.emit('damageApplied', { target: 'player', amount: netDamage, blocked });

        // Monster on-hit status effect (poison / burn)
        const onHit = this.state.monster.onHitStatus;
        if (onHit && netDamage > 0 && Math.random() < onHit.chance) {
          if (onHit.type === 'poison' && shield.immunePoison) {
            this.state.statusMessage = `${shield.nameKo} 효과로 독을 막아냈습니다!`;
          } else {
            this.state.playerStatus[onHit.type] = Math.max(
              this.state.playerStatus[onHit.type],
              onHit.turns
            );
          }
        }

        // Shield reflection damage
        if (shield.reflect > 0 && rawEnemyDamage > 0) {
          this.state.monsterHp = Math.max(0, this.state.monsterHp - shield.reflect);
          this.state.stats.totalDamageDealt += shield.reflect;
          this.emit('damageApplied', { target: 'monster', amount: shield.reflect });
          if (this.state.monsterHp <= 0) {
            this.handleMonsterDefeated();
            return;
          }
        }
      } else {
        this.state.statusMessage = `${this.state.monster.nameKo}: 완성된 줄 없음`;
        this.emit('stateChange');
        await this.delay(this.timing.noLinePauseMs);
        if (token !== this.runToken) return;
      }

      this.state.highlightedLineCells = new Set();
      this.state.highlightOwner = null;

      if (this.state.playerHp <= 0) {
        this.state.phase = PHASES.GAME_OVER;
        this.state.statusMessage = '쓰러졌습니다... 다시 도전하세요!';
        this.clearSavedRun();
        this.emit('sfx', 'gameOver');
        this.emit('stateChange');
        return;
      }

      // Tick player status effects
      await this.applyStatusTick('player', token);
      if (token !== this.runToken) return;
      if (this.state.playerHp <= 0) {
        this.state.phase = PHASES.GAME_OVER;
        this.state.statusMessage = '상태이상으로 쓰러졌습니다...';
        this.clearSavedRun();
        this.emit('sfx', 'gameOver');
        this.emit('stateChange');
        return;
      }

      const enemyNeed = Math.max(0, 4 - this.state.enemyHand.length);
      if (enemyNeed > 0) {
        this.state.enemyHand = this.state.enemyHand.concat(this.drawCards(enemyNeed));
      }

      await this.resetBoardIfFull(token);
      if (token !== this.runToken) return;

      this.beginNextPlayerTurn();
    }

    beginNextPlayerTurn() {
      if (this.state.skillCooldowns.REDRAW > 0) this.state.skillCooldowns.REDRAW--;
      if (this.state.skillCooldowns.HEAL > 0) this.state.skillCooldowns.HEAL--;
      if (this.state.skillCooldowns.FIREBALL > 0) this.state.skillCooldowns.FIREBALL--;

      // Shield HP regeneration
      const shield = getShieldById(this.state.shieldId);
      if (shield.regen > 0 && this.state.playerHp < this.state.playerMaxHp) {
        const before = this.state.playerHp;
        this.state.playerHp = Math.min(this.state.playerMaxHp, this.state.playerHp + shield.regen);
        const healed = this.state.playerHp - before;
        if (healed > 0) {
          this.emit('skillUsed', { skillId: 'REGEN', amount: healed });
        }
      }

      this.state.turnNumber++;
      this.state.phase = PHASES.PLAYER_TURN;
      this.state.selectedHandIndex = null;
      this.state.statusMessage = '당신의 턴 — 카드 2장을 빈 칸에 배치하세요';
      this.saveProgress();
      this.emit('stateChange');
    }
  }

  if (isNode) {
    module.exports = { GameEngine };
  } else {
    root.SNP = root.SNP || {};
    root.SNP.GameEngine = GameEngine;
  }
})(typeof window !== 'undefined' ? window : globalThis);
