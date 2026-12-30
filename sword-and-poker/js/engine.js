/**
 * 소드 앤 포커 (정통 메커니즘 에디션) — 턴 상태 머신 & 던전 RPG 엔진
 *
 * 핵심 메커니즘:
 * - 2장 배치 후 실시간 족보·피해 미리보기 & [공격 확정] / [취소]
 * - 최대 3개 무기 휴대 및 전투 중 실시간 무기 교체 (무기별 10족보 고유 피해표)
 * - 마나(MP) 기반 보드 조작 마법 (보드 카드 2장 맞바꾸기, 손패 교체, 치유, 번개/기절)
 * - 분기형 4층 던전 노드 맵 (전투·보물상자·치유의 샘·대장간 상점·층 보스)
 */
(function (root) {
  'use strict';

  const isNode = typeof module !== 'undefined' && module.exports;
  const Poker = isNode ? require('./poker.js') : root.SNP.Poker;
  const Data = isNode ? require('./data.js') : root.SNP.Data;
  const AI = isNode ? require('./ai.js') : root.SNP.AI;

  const {
    PHASES,
    PLAYER_BASE_MAX_HP,
    PLAYER_MAX_MP,
    MAX_EQUIPPED_WEAPONS,
    STATUS_TICK_DAMAGE,
    SHOP_INN_COST,
    SHOP_HP_UP_COST,
    SHOP_HP_UP_AMOUNT,
    HAND_MP_GAIN,
    HAND_COIN_GAIN,
    MAGIC_SPELLS,
    DUNGEON_FLOORS,
    getWeaponById,
    getShieldById,
    getMonsterById,
    getWeaponLineDamage,
  } = Data;

  const SAVE_KEY = 'snp_classic_kr_save_v3';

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
          lineHighlightMs: 620,
          comboPauseMs: 420,
          noLinePauseMs: 320,
          enemyThinkMs: 400,
          enemyBetweenCardsMs: 420,
          enemyPreResolveMs: 200,
          boardResetMs: 680,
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
    // Save / Resume
    // =========================================================================

    hasSavedRun() {
      const st = safeStorage();
      if (!st) return false;
      try {
        const raw = st.getItem(SAVE_KEY);
        if (!raw) return false;
        const data = JSON.parse(raw);
        return Boolean(data && typeof data.floorIndex === 'number' && data.playerHp > 0);
      } catch (_) {
        return false;
      }
    }

    saveProgress() {
      const st = safeStorage();
      if (!st) return;
      const s = this.state;
      if (s.phase === PHASES.TITLE || s.phase === PHASES.VICTORY || s.phase === PHASES.GAME_OVER) {
        return;
      }
      try {
        const payload = {
          floorIndex: s.floorIndex,
          clearedNodeIds: Array.from(s.clearedNodeIds),
          availableNodeIds: Array.from(s.availableNodeIds),
          playerHp: s.playerHp,
          playerMaxHp: s.playerMaxHp,
          playerMp: s.playerMp,
          gold: s.gold,
          equippedWeapons: s.equippedWeapons.slice(),
          activeWeaponId: s.activeWeaponId,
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
        this.state.floorIndex = Math.min(DUNGEON_FLOORS.length - 1, saved.floorIndex || 0);
        this.state.clearedNodeIds = new Set(saved.clearedNodeIds || []);
        this.state.availableNodeIds = new Set(
          saved.availableNodeIds && saved.availableNodeIds.length > 0
            ? saved.availableNodeIds
            : [DUNGEON_FLOORS[this.state.floorIndex].nodes[0].id]
        );
        this.state.playerHp = Math.max(1, saved.playerHp);
        this.state.playerMaxHp = Math.max(PLAYER_BASE_MAX_HP, saved.playerMaxHp || PLAYER_BASE_MAX_HP);
        this.state.playerMp = Math.max(0, Math.min(PLAYER_MAX_MP, saved.playerMp || 30));
        this.state.gold = saved.gold || 0;
        this.state.ownedWeapons = new Set(saved.ownedWeapons || ['IRON_SWORD', 'BATTLE_AXE']);
        this.state.ownedShields = new Set(saved.ownedShields || ['WOOD_SHIELD']);
        this.state.equippedWeapons = (saved.equippedWeapons || ['IRON_SWORD', 'BATTLE_AXE']).slice(0, MAX_EQUIPPED_WEAPONS);
        this.state.activeWeaponId = this.state.equippedWeapons.includes(saved.activeWeaponId)
          ? saved.activeWeaponId
          : this.state.equippedWeapons[0];
        this.state.shieldId = getShieldById(saved.shieldId).id;
        this.state.stats = Object.assign(
          { totalDamageDealt: 0, totalLinesCompleted: 0, bestHand: null, maxCombo: 0, battlesWon: 0 },
          saved.stats || {}
        );
        this.state.phase = PHASES.DUNGEON_MAP;
        this.state.statusMessage = '저장된 던전 지도로 복귀했습니다';
        this.emit('stateChange');
        return true;
      } catch (_) {
        return false;
      }
    }

    // =========================================================================
    // Initialization & Dungeon Map Navigation
    // =========================================================================

    resetToTitle() {
      this.runToken++;
      const starters = Data.WEAPONS.filter((w) => w.starter).map((w) => w.id);
      this.state = {
        phase: PHASES.TITLE,
        floorIndex: 0,
        currentNode: null,
        clearedNodeIds: new Set(),
        availableNodeIds: new Set([DUNGEON_FLOORS[0].nodes[0].id]),
        eventInfo: null,
        battleReward: null,

        monster: getMonsterById('SLIME'),
        monsterHp: getMonsterById('SLIME').maxHp,
        playerHp: PLAYER_BASE_MAX_HP,
        playerMaxHp: PLAYER_BASE_MAX_HP,
        playerMp: 35,
        playerMaxMp: PLAYER_MAX_MP,
        gold: 20,

        ownedWeapons: new Set(starters),
        ownedShields: new Set(['WOOD_SHIELD']),
        equippedWeapons: starters.slice(0, MAX_EQUIPPED_WEAPONS),
        activeWeaponId: starters[0],
        shieldId: 'WOOD_SHIELD',

        playerStatus: { poison: 0, burn: 0 },
        monsterStatus: { poison: 0, burn: 0, stun: 0 },

        board: createEmptyBoard(),
        scoredLines: new Set(),
        deck: [],
        discardPile: [],
        playerHand: [],
        enemyHand: [],
        selectedHandIndex: null,
        stagedPlacements: [], // [{ card, r, c, originalHandIndex }]
        swapFirstCell: null, // { r, c } during SWAP_SELECT
        recentEnemyCells: [],
        activeLines: [], // [{ line, owner }] for SVG beam drawing
        highlightedLineCells: new Set(),
        highlightOwner: null,
        turnNumber: 1,
        statusMessage: '모험을 시작해 던전을 정복하세요!',
        stats: {
          totalDamageDealt: 0,
          totalLinesCompleted: 0,
          bestHand: null,
          maxCombo: 0,
          battlesWon: 0,
        },
      };
      this.emit('stateChange');
    }

    startNewRun() {
      this.runToken++;
      this.clearSavedRun();
      const starters = Data.WEAPONS.filter((w) => w.starter).map((w) => w.id);
      this.state.floorIndex = 0;
      this.state.currentNode = null;
      this.state.clearedNodeIds = new Set();
      this.state.availableNodeIds = new Set([DUNGEON_FLOORS[0].nodes[0].id]);
      this.state.eventInfo = null;
      this.state.battleReward = null;
      this.state.playerMaxHp = PLAYER_BASE_MAX_HP;
      this.state.playerHp = PLAYER_BASE_MAX_HP;
      this.state.playerMp = 35;
      this.state.gold = 20;
      this.state.ownedWeapons = new Set(starters);
      this.state.ownedShields = new Set(['WOOD_SHIELD']);
      this.state.equippedWeapons = starters.slice(0, MAX_EQUIPPED_WEAPONS);
      this.state.activeWeaponId = starters[0];
      this.state.shieldId = 'WOOD_SHIELD';
      this.state.stats = {
        totalDamageDealt: 0,
        totalLinesCompleted: 0,
        bestHand: null,
        maxCombo: 0,
        battlesWon: 0,
      };
      this.state.phase = PHASES.DUNGEON_MAP;
      this.state.statusMessage = '던전 1층 입구 — 이동할 방을 선택하세요';
      this.saveProgress();
      this.emit('stateChange');
    }

    getCurrentFloor() {
      return DUNGEON_FLOORS[this.state.floorIndex] || DUNGEON_FLOORS[0];
    }

    enterDungeonNode(nodeId) {
      if (this.state.phase !== PHASES.DUNGEON_MAP) return false;
      if (!this.state.availableNodeIds.has(nodeId)) return false;

      const floor = this.getCurrentFloor();
      const node = floor.nodes.find((n) => n.id === nodeId);
      if (!node) return false;

      this.state.currentNode = node;

      if (node.type === 'battle' || node.type === 'boss') {
        this.startBattle(node.monsterId);
        return true;
      }

      if (node.type === 'chest') {
        const bonusGold = node.gold || 50;
        this.state.gold += bonusGold;
        this.state.playerMp = Math.min(PLAYER_MAX_MP, this.state.playerMp + 20);
        this.markCurrentNodeCleared();
        this.state.eventInfo = {
          icon: '🎁',
          title: node.label,
          desc: `반짝이는 보물 상자를 열었습니다! 골드 +${bonusGold}G와 마나 +20을 획득했습니다.`,
        };
        this.state.phase = PHASES.EVENT;
        this.emit('sfx', 'coin');
        this.saveProgress();
        this.emit('stateChange');
        return true;
      }

      if (node.type === 'fountain') {
        const healAmt = Math.round(this.state.playerMaxHp * (node.healPct || 0.5));
        const beforeHp = this.state.playerHp;
        this.state.playerHp = Math.min(this.state.playerMaxHp, this.state.playerHp + healAmt);
        const realHeal = this.state.playerHp - beforeHp;
        const mpGain = node.mpGain || 40;
        this.state.playerMp = Math.min(PLAYER_MAX_MP, this.state.playerMp + mpGain);
        this.markCurrentNodeCleared();
        this.state.eventInfo = {
          icon: '⛲',
          title: node.label,
          desc: `맑은 샘물을 마셨습니다! 체력 +${realHeal}, 마나 +${mpGain} 회복!`,
        };
        this.state.phase = PHASES.EVENT;
        this.emit('sfx', 'heal');
        this.saveProgress();
        this.emit('stateChange');
        return true;
      }

      if (node.type === 'shop') {
        this.state.phase = PHASES.SHOP;
        this.state.statusMessage = '대장간 상점 — 무기·방패를 정비하세요';
        this.emit('sfx', 'select');
        this.emit('stateChange');
        return true;
      }

      return false;
    }

    markCurrentNodeCleared() {
      const node = this.state.currentNode;
      if (!node) return;
      this.state.clearedNodeIds.add(node.id);
      this.state.availableNodeIds = new Set(node.next || []);
    }

    closeEventOrShop() {
      if (this.state.phase === PHASES.SHOP) {
        this.markCurrentNodeCleared();
        this.state.phase = PHASES.DUNGEON_MAP;
        this.saveProgress();
        this.emit('stateChange');
        return true;
      }
      if (this.state.phase === PHASES.EVENT) {
        this.state.eventInfo = null;
        this.state.phase = PHASES.DUNGEON_MAP;
        this.saveProgress();
        this.emit('stateChange');
        return true;
      }
      return false;
    }

    proceedAfterBattleVictory() {
      if (this.state.phase !== PHASES.BATTLE_VICTORY) return false;
      const node = this.state.currentNode;
      this.state.battleReward = null;

      if (node && node.type === 'boss') {
        if (this.state.floorIndex >= DUNGEON_FLOORS.length - 1) {
          this.state.phase = PHASES.VICTORY;
          this.clearSavedRun();
          this.emit('sfx', 'victory');
          this.emit('stateChange');
          return true;
        }
        // Advance to next dungeon floor
        this.state.floorIndex++;
        const nextFloor = this.getCurrentFloor();
        this.state.clearedNodeIds = new Set();
        this.state.availableNodeIds = new Set([nextFloor.nodes[0].id]);
        this.state.playerHp = Math.min(this.state.playerMaxHp, this.state.playerHp + 35);
        this.state.playerMp = Math.min(PLAYER_MAX_MP, this.state.playerMp + 25);
        this.state.phase = PHASES.DUNGEON_MAP;
        this.state.statusMessage = `${nextFloor.nameKo} 도착!`;
        this.saveProgress();
        this.emit('stateChange');
        return true;
      }

      this.markCurrentNodeCleared();
      this.state.phase = PHASES.DUNGEON_MAP;
      this.saveProgress();
      this.emit('stateChange');
      return true;
    }

    // =========================================================================
    // Shop & Multi-Weapon Loadout Management
    // =========================================================================

    buyOrToggleWeapon(weaponId) {
      if (this.state.phase !== PHASES.SHOP) return false;
      const weapon = getWeaponById(weaponId);

      if (!this.state.ownedWeapons.has(weapon.id)) {
        if (this.state.gold < weapon.price) return false;
        this.state.gold -= weapon.price;
        this.state.ownedWeapons.add(weapon.id);
        this.emit('sfx', 'coin');
      } else {
        this.emit('sfx', 'select');
      }

      // Equip into 3-slot battle loadout
      const idx = this.state.equippedWeapons.indexOf(weapon.id);
      if (idx !== -1) {
        // Already equipped -> make active (or unequip if >1 equipped? Keep simple: set active)
        this.state.activeWeaponId = weapon.id;
      } else if (this.state.equippedWeapons.length < MAX_EQUIPPED_WEAPONS) {
        this.state.equippedWeapons.push(weapon.id);
        this.state.activeWeaponId = weapon.id;
      } else {
        // Replace currently active slot with newly selected weapon
        const activeIdx = this.state.equippedWeapons.indexOf(this.state.activeWeaponId);
        const replaceAt = activeIdx >= 0 ? activeIdx : 0;
        this.state.equippedWeapons[replaceAt] = weapon.id;
        this.state.activeWeaponId = weapon.id;
      }

      this.saveProgress();
      this.emit('stateChange');
      return true;
    }

    buyOrEquipShield(shieldId) {
      if (this.state.phase !== PHASES.SHOP) return false;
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
      if (this.state.phase !== PHASES.SHOP) return false;
      if (this.state.gold < SHOP_INN_COST) return false;
      if (this.state.playerHp >= this.state.playerMaxHp && this.state.playerMp >= PLAYER_MAX_MP) return false;
      this.state.gold -= SHOP_INN_COST;
      this.state.playerHp = this.state.playerMaxHp;
      this.state.playerMp = PLAYER_MAX_MP;
      this.emit('sfx', 'heal');
      this.saveProgress();
      this.emit('stateChange');
      return true;
    }

    buyMaxHpUp() {
      if (this.state.phase !== PHASES.SHOP) return false;
      if (this.state.gold < SHOP_HP_UP_COST) return false;
      this.state.gold -= SHOP_HP_UP_COST;
      this.state.playerMaxHp += SHOP_HP_UP_AMOUNT;
      this.state.playerHp = Math.min(this.state.playerMaxHp, this.state.playerHp + SHOP_HP_UP_AMOUNT);
      this.emit('sfx', 'coin');
      this.saveProgress();
      this.emit('stateChange');
      return true;
    }

    // =========================================================================
    // Battle Initialization & Live Preview Calculation
    // =========================================================================

    startBattle(monsterId) {
      this.runToken++;
      const monster = getMonsterById(monsterId);
      const freshDeck = Poker.shuffleDeck(Poker.createDeck());

      const board = createEmptyBoard();
      for (let r = 1; r <= 3; r++) {
        for (let c = 1; c <= 3; c++) {
          board[r][c] = freshDeck.pop();
        }
      }

      this.state.monster = monster;
      this.state.monsterHp = monster.maxHp;
      this.state.playerStatus = { poison: 0, burn: 0 };
      this.state.monsterStatus = { poison: 0, burn: 0, stun: 0 };
      this.state.board = board;
      this.state.scoredLines = new Set();
      this.state.deck = freshDeck;
      this.state.discardPile = [];
      this.state.playerHand = [freshDeck.pop(), freshDeck.pop(), freshDeck.pop(), freshDeck.pop()];
      this.state.enemyHand = [freshDeck.pop(), freshDeck.pop(), freshDeck.pop(), freshDeck.pop()];
      this.state.selectedHandIndex = null;
      this.state.stagedPlacements = [];
      this.state.swapFirstCell = null;
      this.state.recentEnemyCells = [];
      this.state.activeLines = [];
      this.state.highlightedLineCells = new Set();
      this.state.highlightOwner = null;
      this.state.turnNumber = 1;
      this.state.phase = PHASES.PLAYER_TURN;
      this.state.statusMessage = `${monster.nameKo} 출현! 손패 2장을 배치하세요`;

      this.emit('sfx', 'select');
      this.emit('stateChange');
    }

    /**
     * Compute exact live preview when 2 cards are staged on the board
     * using the currently selected active weapon.
     */
    computeStagedPreview() {
      if (this.state.phase !== PHASES.PLAYER_TURN || this.state.stagedPlacements.length !== 2) {
        return null;
      }

      const completed = Poker.findNewlyCompletedLines(this.state.board, this.state.scoredLines);
      const weapon = getWeaponById(this.state.activeWeaponId);
      const armor = this.state.monster.armor || 0;

      let rawDamage = 0;
      let mpGain = 0;
      let coinGain = 0;
      const lines = completed.map((item) => {
        const dmg = getWeaponLineDamage(weapon, item.evaluation);
        rawDamage += dmg;
        mpGain += HAND_MP_GAIN[item.evaluation.id] || 10;
        coinGain += HAND_COIN_GAIN[item.evaluation.id] || 1;
        const statusProc = weapon.inflictStatus ? weapon.inflictStatus(item.evaluation) : null;
        return {
          line: item.line,
          evaluation: item.evaluation,
          damage: dmg,
          statusProc,
        };
      });

      const comboBonus = lines.length >= 2 ? (weapon.comboBonus || 0) : 0;
      const totalBeforeArmor = rawDamage + comboBonus;
      const finalDamage = lines.length > 0 ? Math.max(1, totalBeforeArmor - armor) : 0;
      const lifesteal =
        finalDamage > 0 && weapon.lifestealPct > 0
          ? Math.max(1, Math.round(finalDamage * weapon.lifestealPct))
          : 0;

      return {
        weapon,
        lines,
        rawDamage,
        comboBonus,
        armorBlocked: lines.length > 0 ? Math.min(armor, totalBeforeArmor - 1) : 0,
        finalDamage,
        mpGain,
        coinGain,
        lifesteal,
      };
    }

    getSnapshot() {
      const s = this.state;
      const preview = this.computeStagedPreview();
      return {
        phase: s.phase,
        floorIndex: s.floorIndex,
        totalFloors: DUNGEON_FLOORS.length,
        floor: this.getCurrentFloor(),
        currentNode: s.currentNode,
        clearedNodeIds: new Set(s.clearedNodeIds),
        availableNodeIds: new Set(s.availableNodeIds),
        eventInfo: s.eventInfo,
        battleReward: s.battleReward,

        monster: s.monster,
        monsterHp: s.monsterHp,
        playerHp: s.playerHp,
        playerMaxHp: s.playerMaxHp,
        playerMp: s.playerMp,
        playerMaxMp: s.playerMaxMp,
        gold: s.gold,

        equippedWeapons: s.equippedWeapons.map(getWeaponById),
        activeWeapon: getWeaponById(s.activeWeaponId),
        activeWeaponId: s.activeWeaponId,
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
        swapFirstCell: s.swapFirstCell,
        recentEnemyCells: s.recentEnemyCells,
        activeLines: s.activeLines,
        highlightedLineCells: s.highlightedLineCells,
        highlightOwner: s.highlightOwner,
        preview,
        turnNumber: s.turnNumber,
        statusMessage: s.statusMessage,
        matchPointCells: Poker.getMatchPointCells(s.board, s.scoredLines),
        hasSavedRun: this.hasSavedRun(),
        stats: Object.assign({}, s.stats),
      };
    }

    drawCards(count) {
      const drawn = [];
      for (let i = 0; i < count; i++) {
        if (this.state.deck.length === 0) this.refillDeckSafely();
        if (this.state.deck.length > 0) drawn.push(this.state.deck.pop());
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
      this.state.activeLines = [];
      this.state.highlightedLineCells = new Set();
      this.emit('stateChange');
      return true;
    }

    // =========================================================================
    // Player Turn Actions (Mid-turn Weapon Switch, 2-Card Staging, Magic)
    // =========================================================================

    switchActiveWeapon(weaponId) {
      if (this.state.phase !== PHASES.PLAYER_TURN && this.state.phase !== PHASES.SWAP_SELECT) {
        return false;
      }
      if (!this.state.equippedWeapons.includes(weaponId)) return false;
      this.state.activeWeaponId = weaponId;
      this.emit('sfx', 'select');
      this.updatePreviewStatus();
      this.emit('stateChange');
      return true;
    }

    updatePreviewStatus() {
      if (this.state.stagedPlacements.length === 2) {
        const preview = this.computeStagedPreview();
        if (preview && preview.lines.length > 0) {
          const names = preview.lines.map((l) => l.evaluation.nameKo).join(' + ');
          this.state.statusMessage = `미리보기: ${names} → ${preview.finalDamage} 피해 (무기 변경·공격 확정 가능)`;
        } else {
          this.state.statusMessage = '완성된 5장 줄 없음 — 취소하거나 턴 종료를 누르세요';
        }
      }
    }

    selectHandCard(handIndex) {
      if (this.state.phase !== PHASES.PLAYER_TURN) return false;
      if (this.state.stagedPlacements.length >= 2) {
        this.state.statusMessage = '이미 2장을 놓았습니다! 공격 확정 또는 보드 카드를 탭해 취소하세요';
        this.emit('stateChange');
        return false;
      }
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
      if (r < 0 || r >= 5 || c < 0 || c >= 5) return false;

      // Board Swap Magic mode
      if (this.state.phase === PHASES.SWAP_SELECT) {
        if (!this.state.board[r][c]) return false;
        if (!this.state.swapFirstCell) {
          this.state.swapFirstCell = { r, c };
          this.state.statusMessage = '맞바꿀 두 번째 보드 카드를 선택하세요';
          this.emit('sfx', 'select');
          this.emit('stateChange');
          return true;
        }
        const first = this.state.swapFirstCell;
        if (first.r === r && first.c === c) {
          this.state.swapFirstCell = null;
          this.state.statusMessage = '교체할 첫 번째 보드 카드를 선택하세요';
          this.emit('sfx', 'undo');
          this.emit('stateChange');
          return true;
        }
        // Perform swap!
        const tmp = this.state.board[first.r][first.c];
        this.state.board[first.r][first.c] = this.state.board[r][c];
        this.state.board[r][c] = tmp;
        this.state.playerMp = Math.max(0, this.state.playerMp - MAGIC_SPELLS.SWAP_BOARD.mpCost);
        this.state.swapFirstCell = null;
        this.state.phase = PHASES.PLAYER_TURN;
        this.state.statusMessage = '보드 카드 위치 교체 완료! 이제 카드 2장을 배치하세요';
        this.emit('skillUsed', { skillId: 'SWAP_BOARD' });
        this.emit('sfx', 'redraw');
        this.emit('stateChange');
        return true;
      }

      if (this.state.phase !== PHASES.PLAYER_TURN) return false;

      // Tapping any currently staged card returns it to hand
      const stagedIdx = this.state.stagedPlacements.findIndex((p) => p.r === r && p.c === c);
      if (stagedIdx !== -1) {
        return this.undoSpecificStagedCard(stagedIdx);
      }

      if (this.state.board[r][c] !== null) return false;
      if (this.state.stagedPlacements.length >= 2) {
        this.state.statusMessage = '2장 배치 완료! [공격 확정]을 누르거나 놓은 카드를 탭해 취소하세요';
        this.emit('stateChange');
        return false;
      }
      if (this.state.selectedHandIndex === null) {
        this.state.statusMessage = '먼저 아래 손패에서 카드를 탭해 선택하세요!';
        this.emit('stateChange');
        return false;
      }

      const idx = this.state.selectedHandIndex;
      const card = this.state.playerHand.splice(idx, 1)[0];
      this.state.board[r][c] = card;
      this.state.stagedPlacements.push({ card, r, c, originalHandIndex: idx });
      this.state.selectedHandIndex = null;
      this.state.recentEnemyCells = [];
      this.emit('sfx', 'place');

      if (this.state.stagedPlacements.length === 1) {
        this.state.statusMessage = '1/2장 배치됨 — 1장 더 배치하세요 (놓은 카드 탭 시 취소)';
      } else {
        this.updatePreviewStatus();
      }
      this.emit('stateChange');
      return true;
    }

    undoSpecificStagedCard(stagedIdx) {
      if (this.state.phase !== PHASES.PLAYER_TURN) return false;
      if (stagedIdx < 0 || stagedIdx >= this.state.stagedPlacements.length) return false;

      const [staged] = this.state.stagedPlacements.splice(stagedIdx, 1);
      this.state.board[staged.r][staged.c] = null;
      const insertAt = Math.min(staged.originalHandIndex, this.state.playerHand.length);
      this.state.playerHand.splice(insertAt, 0, staged.card);
      this.state.selectedHandIndex = insertAt;
      this.state.statusMessage =
        this.state.stagedPlacements.length === 1
          ? '2번째 카드 취소됨 — 다른 칸에 배치하세요'
          : '배치 취소됨 — 손패에서 카드를 선택하세요';
      this.emit('sfx', 'undo');
      this.emit('stateChange');
      return true;
    }

    undoStagedCard() {
      if (this.state.stagedPlacements.length === 0) return false;
      return this.undoSpecificStagedCard(this.state.stagedPlacements.length - 1);
    }

    returnAllStagedCards() {
      while (this.state.stagedPlacements.length > 0) {
        const staged = this.state.stagedPlacements.pop();
        this.state.board[staged.r][staged.c] = null;
        this.state.playerHand.push(staged.card);
      }
      this.state.selectedHandIndex = null;
    }

    confirmPlayerAttack() {
      if (this.state.phase !== PHASES.PLAYER_TURN) return false;
      if (this.state.stagedPlacements.length !== 2) return false;

      this.state.phase = PHASES.RESOLVING_PLAYER;
      this.state.statusMessage = '공격 개시!';
      this.emit('stateChange');
      this.resolvePlayerTurn(this.runToken);
      return true;
    }

    castMagic(spellId) {
      // Toggle off swap select mode if clicking SWAP_BOARD again
      if (spellId === 'SWAP_BOARD' && this.state.phase === PHASES.SWAP_SELECT) {
        this.state.phase = PHASES.PLAYER_TURN;
        this.state.swapFirstCell = null;
        this.state.statusMessage = '보드 교체 마법 취소됨';
        this.emit('sfx', 'undo');
        this.emit('stateChange');
        return true;
      }

      if (this.state.phase !== PHASES.PLAYER_TURN) return false;
      const spell = MAGIC_SPELLS[spellId];
      if (!spell) return false;
      if (this.state.playerMp < spell.mpCost) {
        this.state.statusMessage = `마나가 부족합니다! (필요 MP ${spell.mpCost})`;
        this.emit('stateChange');
        return false;
      }

      if (spellId === 'SWAP_BOARD') {
        this.returnAllStagedCards();
        this.state.phase = PHASES.SWAP_SELECT;
        this.state.swapFirstCell = null;
        this.state.statusMessage = '보드에서 위치를 맞바꿀 카드 2장을 차례로 탭하세요';
        this.emit('sfx', 'select');
        this.emit('stateChange');
        return true;
      }

      if (spellId === 'REDRAW') {
        this.returnAllStagedCards();
        this.state.playerMp -= spell.mpCost;
        while (this.state.playerHand.length > 0) {
          this.state.discardPile.push(this.state.playerHand.pop());
        }
        this.state.playerHand = this.drawCards(4);
        this.state.statusMessage = '손패 교체 완료! 새 카드 4장을 받았습니다';
        this.emit('skillUsed', { skillId: 'REDRAW' });
        this.emit('sfx', 'redraw');
        this.emit('stateChange');
        return true;
      }

      if (spellId === 'HEAL') {
        const hasDebuff = this.state.playerStatus.poison > 0 || this.state.playerStatus.burn > 0;
        if (this.state.playerHp >= this.state.playerMaxHp && !hasDebuff) {
          this.state.statusMessage = '체력이 가득 차 있고 상태이상도 없습니다!';
          this.emit('stateChange');
          return false;
        }
        this.state.playerMp -= spell.mpCost;
        const before = this.state.playerHp;
        this.state.playerHp = Math.min(this.state.playerMaxHp, this.state.playerHp + spell.healAmount);
        const healed = this.state.playerHp - before;
        this.state.playerStatus.poison = 0;
        this.state.playerStatus.burn = 0;
        this.state.statusMessage = hasDebuff
          ? `치유의 빛! 체력 +${healed} & 상태이상 해제`
          : `치유의 빛! 체력 +${healed} 회복`;
        this.emit('skillUsed', { skillId: 'HEAL', amount: healed, cleansed: hasDebuff });
        this.emit('sfx', 'heal');
        this.emit('stateChange');
        return true;
      }

      if (spellId === 'LIGHTNING') {
        this.state.playerMp -= spell.mpCost;
        const dmg = spell.damage;
        this.state.monsterHp = Math.max(0, this.state.monsterHp - dmg);
        this.state.stats.totalDamageDealt += dmg;
        let stunned = false;
        if (Math.random() < spell.stunChance) {
          this.state.monsterStatus.stun = Math.max(this.state.monsterStatus.stun, 1);
          stunned = true;
        }
        this.state.statusMessage = stunned
          ? `번개 낙하! ${dmg} 고정 피해 + 몬스터 기절!`
          : `번개 낙하! ${dmg} 고정 마법 피해`;
        this.emit('skillUsed', { skillId: 'LIGHTNING', amount: dmg, stunned });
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

    handleMonsterDefeated() {
      const reward = this.state.monster.goldReward;
      this.state.gold += reward;
      this.state.stats.battlesWon++;
      this.state.stagedPlacements = [];
      this.state.activeLines = [];
      this.state.highlightedLineCells = new Set();
      this.state.highlightOwner = null;
      this.state.battleReward = {
        monsterName: this.state.monster.nameKo,
        goldEarned: reward,
        isBoss: Boolean(this.state.currentNode && this.state.currentNode.type === 'boss'),
        isFinalBoss: Boolean(
          this.state.currentNode &&
            this.state.currentNode.type === 'boss' &&
            this.state.floorIndex >= DUNGEON_FLOORS.length - 1
        ),
      };
      this.state.phase = PHASES.BATTLE_VICTORY;
      this.state.statusMessage = `${this.state.monster.nameKo} 처치! +${reward}G 획득`;
      this.emit('sfx', 'victory');
      this.saveProgress();
      this.emit('stateChange');
    }

    async applyStatusTick(target, token) {
      const statusObj = target === 'monster' ? this.state.monsterStatus : this.state.playerStatus;
      const labels = [];
      if (statusObj.poison > 0) {
        statusObj.poison--;
        labels.push('독');
      }
      if (statusObj.burn > 0) {
        statusObj.burn--;
        labels.push('화상');
      }
      if (labels.length === 0) return;

      const tickDmg = labels.length * STATUS_TICK_DAMAGE;
      const tag = labels.join('·') + ' 피해';

      if (target === 'monster') {
        this.state.monsterHp = Math.max(0, this.state.monsterHp - tickDmg);
        this.state.stats.totalDamageDealt += tickDmg;
        this.state.statusMessage = `${this.state.monster.nameKo} ${tag}! -${tickDmg}`;
        this.emit('damageApplied', { target: 'monster', amount: tickDmg });
      } else {
        this.state.playerHp = Math.max(0, this.state.playerHp - tickDmg);
        this.state.statusMessage = `상태이상 ${tag}! -${tickDmg}`;
        this.emit('damageApplied', { target: 'player', amount: tickDmg });
      }
      this.emit('stateChange');
      await this.delay(this.timing.statusTickMs);
      if (token !== this.runToken) return;
    }

    async resolvePlayerTurn(token) {
      const completed = Poker.findNewlyCompletedLines(this.state.board, this.state.scoredLines);
      const weapon = getWeaponById(this.state.activeWeaponId);
      const armor = this.state.monster.armor || 0;

      if (completed.length > 0) {
        let rawTotal = 0;
        let mpGain = 0;
        let coinGain = 0;
        const results = completed.map((item) => {
          this.state.scoredLines.add(item.line.id);
          const dmg = getWeaponLineDamage(weapon, item.evaluation);
          mpGain += HAND_MP_GAIN[item.evaluation.id] || 10;
          coinGain += HAND_COIN_GAIN[item.evaluation.id] || 1;
          const statusProc = weapon.inflictStatus ? weapon.inflictStatus(item.evaluation) : null;
          return { line: item.line, evaluation: item.evaluation, damage: dmg, statusProc };
        });

        this.state.stats.totalLinesCompleted += results.length;
        if (results.length > this.state.stats.maxCombo) {
          this.state.stats.maxCombo = results.length;
        }

        for (let i = 0; i < results.length; i++) {
          const lr = results[i];
          rawTotal += lr.damage;

          if (lr.statusProc) {
            this.state.monsterStatus[lr.statusProc.type] = Math.max(
              this.state.monsterStatus[lr.statusProc.type],
              lr.statusProc.turns
            );
          }

          if (!this.state.stats.bestHand || lr.evaluation.rankLevel > this.state.stats.bestHand.rankLevel) {
            this.state.stats.bestHand = lr.evaluation;
          }

          this.state.activeLines = [{ line: lr.line, owner: 'player' }];
          this.state.highlightedLineCells = new Set(lr.line.cells.map((c) => c.r + ',' + c.c));
          this.state.highlightOwner = 'player';
          this.state.statusMessage = `${weapon.icon} ${lr.evaluation.nameKo}! ${lr.damage} 피해`;

          this.emit('lineScored', {
            owner: 'player',
            line: lr.line,
            evaluation: lr.evaluation,
            damage: lr.damage,
            bonusLabel: `${weapon.nameKo}${lr.statusProc ? (lr.statusProc.type === 'stun' ? ' · 기절!' : lr.statusProc.type === 'poison' ? ' · 독!' : ' · 화상!') : ''}`,
          });
          this.emit('sfx', { type: 'attack', rankLevel: lr.evaluation.rankLevel });
          this.emit('stateChange');

          await this.delay(this.timing.lineHighlightMs);
          if (token !== this.runToken) return;
        }

        const comboBonus = results.length >= 2 ? (weapon.comboBonus || 0) : 0;
        const totalBeforeArmor = rawTotal + comboBonus;
        if (results.length >= 2) {
          this.state.activeLines = results.map((r) => ({ line: r.line, owner: 'player' }));
          this.state.statusMessage = `🔥 ${results.length}연속 콤보! 총 ${totalBeforeArmor} 피해`;
          this.emit('comboTriggered', {
            owner: 'player',
            count: results.length,
            totalDamage: totalBeforeArmor,
            bonusLabel: comboBonus > 0 ? `${weapon.nameKo} +${comboBonus}` : null,
          });
          this.emit('sfx', 'combo');
          this.emit('stateChange');
          await this.delay(this.timing.comboPauseMs);
          if (token !== this.runToken) return;
        }

        const finalDamage = Math.max(1, totalBeforeArmor - armor);
        this.state.monsterHp = Math.max(0, this.state.monsterHp - finalDamage);
        this.state.stats.totalDamageDealt += finalDamage;
        this.state.playerMp = Math.min(PLAYER_MAX_MP, this.state.playerMp + mpGain);
        this.state.gold += coinGain;
        this.emit('damageApplied', { target: 'monster', amount: finalDamage, coinGain, mpGain });

        // Weapon lifesteal
        if (weapon.lifestealPct > 0 && finalDamage > 0) {
          const steal = Math.max(1, Math.round(finalDamage * weapon.lifestealPct));
          const before = this.state.playerHp;
          this.state.playerHp = Math.min(this.state.playerMaxHp, this.state.playerHp + steal);
          if (this.state.playerHp > before) {
            this.emit('skillUsed', { skillId: 'LIFESTEAL', amount: this.state.playerHp - before });
          }
        }
      } else {
        this.state.statusMessage = '완성된 5장 줄 없음 — 턴 종료';
        this.emit('stateChange');
        await this.delay(this.timing.noLinePauseMs);
        if (token !== this.runToken) return;
      }

      this.state.stagedPlacements = [];
      this.state.activeLines = [];
      this.state.highlightedLineCells = new Set();
      this.state.highlightOwner = null;

      if (this.state.monsterHp <= 0) {
        this.handleMonsterDefeated();
        return;
      }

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

      // Check monster Stun!
      if (this.state.monsterStatus.stun > 0) {
        this.state.monsterStatus.stun--;
        this.state.statusMessage = `⚡ ${this.state.monster.nameKo} 기절! 적 턴을 건너뜁니다`;
        this.emit('stunSkipped', { monsterName: this.state.monster.nameKo });
        this.emit('stateChange');
        await this.delay(this.timing.lineHighlightMs);
        if (token !== this.runToken) return;
        this.beginNextPlayerTurn();
        return;
      }

      this.state.phase = PHASES.ENEMY_TURN;
      this.state.statusMessage = `${this.state.monster.nameKo}의 턴...`;
      this.emit('stateChange');
      this.runEnemyTurn(token);
    }

    async runEnemyTurn(token) {
      await this.delay(this.timing.enemyThinkMs);
      if (token !== this.runToken) return;

      if (this.state.enemyHand.length < 2) {
        this.state.enemyHand = this.state.enemyHand.concat(this.drawCards(4 - this.state.enemyHand.length));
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
      [p1.handIndex, p2.handIndex].sort((a, b) => b - a).forEach((i) => this.state.enemyHand.splice(i, 1));

      this.state.board[p1.r][p1.c] = p1.card;
      this.state.recentEnemyCells = [{ r: p1.r, c: p1.c }];
      this.state.statusMessage = `${this.state.monster.nameKo} 카드 배치 중 (1/2)...`;
      this.emit('sfx', 'place');
      this.emit('stateChange');

      await this.delay(this.timing.enemyBetweenCardsMs);
      if (token !== this.runToken) return;

      this.state.board[p2.r][p2.c] = p2.card;
      this.state.recentEnemyCells = [{ r: p1.r, c: p1.c }, { r: p2.r, c: p2.c }];
      this.state.phase = PHASES.RESOLVING_ENEMY;
      this.state.statusMessage = `${this.state.monster.nameKo} 족보 판정 중...`;
      this.emit('sfx', 'place');
      this.emit('stateChange');

      await this.delay(this.timing.enemyPreResolveMs);
      if (token !== this.runToken) return;

      const completed = Poker.findNewlyCompletedLines(this.state.board, this.state.scoredLines);
      let rawEnemyDamage = 0;
      let highestEnemyRank = 0;
      const mult = this.state.monster.atkMultiplier;
      const shield = getShieldById(this.state.shieldId);

      if (completed.length > 0) {
        for (let i = 0; i < completed.length; i++) {
          const item = completed[i];
          this.state.scoredLines.add(item.line.id);
          const dmg = Math.max(1, Math.round(item.evaluation.baseDamage * mult));
          rawEnemyDamage += dmg;
          if (item.evaluation.rankLevel > highestEnemyRank) highestEnemyRank = item.evaluation.rankLevel;

          this.state.activeLines = [{ line: item.line, owner: 'enemy' }];
          this.state.highlightedLineCells = new Set(item.line.cells.map((c) => c.r + ',' + c.c));
          this.state.highlightOwner = 'enemy';
          this.state.statusMessage = `적 공격! ${item.evaluation.nameKo} (${dmg} 피해)`;

          this.emit('lineScored', {
            owner: 'enemy',
            line: item.line,
            evaluation: item.evaluation,
            damage: dmg,
            bonusLabel: mult !== 1 ? `공격 x${mult}` : null,
          });
          this.emit('sfx', 'enemyHit');
          this.emit('stateChange');

          await this.delay(this.timing.lineHighlightMs);
          if (token !== this.runToken) return;
        }

        if (completed.length >= 2) {
          this.state.activeLines = completed.map((c) => ({ line: c.line, owner: 'enemy' }));
          this.state.statusMessage = `적 ${completed.length}연속 콤보!`;
          this.emit('comboTriggered', { owner: 'enemy', count: completed.length, totalDamage: rawEnemyDamage });
          this.emit('stateChange');
          await this.delay(this.timing.comboPauseMs);
          if (token !== this.runToken) return;
        }

        // Shield conditional defense + reflection
        const totalDef = shield.defense + (highestEnemyRank >= 2 ? (shield.highHandBonusDef || 0) : 0);
        const blocked = Math.min(rawEnemyDamage, totalDef);
        const netDamage = Math.max(0, rawEnemyDamage - totalDef);
        this.state.playerHp = Math.max(0, this.state.playerHp - netDamage);
        this.emit('damageApplied', { target: 'player', amount: netDamage, blocked });

        const onHit = this.state.monster.onHitStatus;
        if (onHit && netDamage > 0 && Math.random() < onHit.chance) {
          if (onHit.type === 'poison' && shield.immunePoison) {
            this.state.statusMessage = `${shield.nameKo} 효과로 독을 막아냈습니다!`;
          } else {
            this.state.playerStatus[onHit.type] = Math.max(this.state.playerStatus[onHit.type], onHit.turns);
          }
        }

        if (shield.reflectPct > 0 && rawEnemyDamage > 0) {
          const reflectDmg = Math.max(1, Math.round(rawEnemyDamage * shield.reflectPct));
          this.state.monsterHp = Math.max(0, this.state.monsterHp - reflectDmg);
          this.state.stats.totalDamageDealt += reflectDmg;
          this.emit('damageApplied', { target: 'monster', amount: reflectDmg });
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

      this.state.activeLines = [];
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
      const shield = getShieldById(this.state.shieldId);
      if (shield.regen > 0 && this.state.playerHp < this.state.playerMaxHp) {
        const before = this.state.playerHp;
        this.state.playerHp = Math.min(this.state.playerMaxHp, this.state.playerHp + shield.regen);
        if (this.state.playerHp > before) {
          this.emit('skillUsed', { skillId: 'REGEN', amount: this.state.playerHp - before });
        }
      }
      this.state.turnNumber++;
      this.state.phase = PHASES.PLAYER_TURN;
      this.state.selectedHandIndex = null;
      this.state.statusMessage = '당신의 턴 — 손패 2장을 배치하세요';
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
