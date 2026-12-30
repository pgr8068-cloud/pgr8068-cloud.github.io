/**
 * 소드 앤 포커 (클래식 던전 에디션) — 턴 상태 머신 & 마을↔던전 RPG 엔진
 *
 * 구조:
 * - 마을(상점·여관·무기/방패/마법 세팅) ↔ 던전(B1F~B4F 순차 전투 → 층 보스 → 다음 층 해금)
 * - 전투당 사용 횟수 제한 마법 (MP 없음)
 * - 52장 덱, 중앙 3×3 초기 배치, 턴당 2장 배치, 25칸 만석 시 보드 리셋
 * - 2장 배치 미리보기 상태에서 무기 스왑 시 예상 피해 즉시 갱신 + [공격 확정]/[취소]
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
    MAX_EQUIPPED_WEAPONS,
    MAX_EQUIPPED_SPELLS,
    INN_REST_COST,
    HP_UP_COST,
    HP_UP_AMOUNT,
    STATUS_TICK_DAMAGE,
    HAND_COIN_GAIN,
    DUNGEON_FLOORS,
    getWeaponById,
    getShieldById,
    getSpellById,
    getMonsterById,
    getWeaponLineDamage,
  } = Data;

  const SAVE_KEY = 'snp_town_dungeon_save_v4';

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
          lineHighlightMs: 600,
          comboPauseMs: 400,
          noLinePauseMs: 300,
          enemyThinkMs: 380,
          enemyBetweenCardsMs: 400,
          enemyPreResolveMs: 180,
          boardResetMs: 650,
          statusTickMs: 320,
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
        return Boolean(data && typeof data.maxUnlockedFloor === 'number' && data.playerHp > 0);
      } catch (_) {
        return false;
      }
    }

    saveProgress() {
      const st = safeStorage();
      if (!st) return;
      const s = this.state;
      if (s.phase === PHASES.TITLE || s.phase === PHASES.GAME_OVER) return;
      try {
        st.setItem(
          SAVE_KEY,
          JSON.stringify({
            floorIndex: s.floorIndex,
            maxUnlockedFloor: s.maxUnlockedFloor,
            playerHp: s.playerHp,
            playerMaxHp: s.playerMaxHp,
            gold: s.gold,
            ownedWeapons: Array.from(s.ownedWeapons),
            ownedShields: Array.from(s.ownedShields),
            ownedSpells: Array.from(s.ownedSpells),
            equippedWeapons: s.equippedWeapons.slice(),
            activeWeaponId: s.activeWeaponId,
            shieldId: s.shieldId,
            equippedSpells: s.equippedSpells.slice(),
            stats: s.stats,
          })
        );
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
        this.state.maxUnlockedFloor = Math.min(DUNGEON_FLOORS.length - 1, saved.maxUnlockedFloor || 0);
        this.state.encounterIndex = 0;
        this.state.playerHp = Math.max(1, saved.playerHp);
        this.state.playerMaxHp = Math.max(PLAYER_BASE_MAX_HP, saved.playerMaxHp || PLAYER_BASE_MAX_HP);
        this.state.gold = saved.gold || 0;
        this.state.ownedWeapons = new Set(saved.ownedWeapons || ['BROAD_SWORD', 'HAND_AXE']);
        this.state.ownedShields = new Set(saved.ownedShields || ['BUCKLER']);
        this.state.ownedSpells = new Set(saved.ownedSpells || ['REDRAW', 'HEAL']);
        this.state.equippedWeapons = (saved.equippedWeapons || ['BROAD_SWORD', 'HAND_AXE']).slice(0, MAX_EQUIPPED_WEAPONS);
        this.state.activeWeaponId = this.state.equippedWeapons.includes(saved.activeWeaponId)
          ? saved.activeWeaponId
          : this.state.equippedWeapons[0];
        this.state.shieldId = getShieldById(saved.shieldId).id;
        this.state.equippedSpells = (saved.equippedSpells || ['REDRAW', 'HEAL']).slice(0, MAX_EQUIPPED_SPELLS);
        this.state.stats = Object.assign(
          { totalDamageDealt: 0, totalLinesCompleted: 0, bestHand: null, maxCombo: 0, battlesWon: 0 },
          saved.stats || {}
        );
        this.state.phase = PHASES.TOWN;
        this.emit('stateChange');
        return true;
      } catch (_) {
        return false;
      }
    }

    // =========================================================================
    // Initialization & Town <-> Dungeon Transitions
    // =========================================================================

    resetToTitle() {
      this.runToken++;
      const starterWeapons = Data.WEAPONS.filter((w) => w.starter).map((w) => w.id);
      const starterSpells = Data.SPELLS.filter((s) => s.starter).map((s) => s.id);
      this.state = {
        phase: PHASES.TITLE,
        floorIndex: 0,
        maxUnlockedFloor: 0,
        encounterIndex: 0,
        battleReward: null,

        monster: getMonsterById('SLIME'),
        monsterHp: getMonsterById('SLIME').maxHp,
        playerHp: PLAYER_BASE_MAX_HP,
        playerMaxHp: PLAYER_BASE_MAX_HP,
        gold: 25,

        ownedWeapons: new Set(starterWeapons),
        ownedShields: new Set(['BUCKLER']),
        ownedSpells: new Set(starterSpells),
        equippedWeapons: starterWeapons.slice(0, MAX_EQUIPPED_WEAPONS),
        activeWeaponId: starterWeapons[0],
        shieldId: 'BUCKLER',
        equippedSpells: starterSpells.slice(0, MAX_EQUIPPED_SPELLS),
        spellUsesLeft: {},

        playerStatus: { poison: 0, burn: 0 },
        monsterStatus: { poison: 0, burn: 0, stun: 0 },

        board: createEmptyBoard(),
        scoredLines: new Set(),
        deck: [],
        discardPile: [],
        playerHand: [],
        enemyHand: [],
        selectedHandIndex: null,
        stagedPlacements: [],
        swapFirstCell: null,
        recentEnemyCells: [],
        activeLines: [],
        highlightedLineCells: new Set(),
        highlightOwner: null,
        turnNumber: 1,
        statusMessage: '손패에서 카드 2장을 배치하세요',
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
      const starterWeapons = Data.WEAPONS.filter((w) => w.starter).map((w) => w.id);
      const starterSpells = Data.SPELLS.filter((s) => s.starter).map((s) => s.id);
      this.state.floorIndex = 0;
      this.state.maxUnlockedFloor = 0;
      this.state.encounterIndex = 0;
      this.state.battleReward = null;
      this.state.playerMaxHp = PLAYER_BASE_MAX_HP;
      this.state.playerHp = PLAYER_BASE_MAX_HP;
      this.state.gold = 25;
      this.state.ownedWeapons = new Set(starterWeapons);
      this.state.ownedShields = new Set(['BUCKLER']);
      this.state.ownedSpells = new Set(starterSpells);
      this.state.equippedWeapons = starterWeapons.slice(0, MAX_EQUIPPED_WEAPONS);
      this.state.activeWeaponId = starterWeapons[0];
      this.state.shieldId = 'BUCKLER';
      this.state.equippedSpells = starterSpells.slice(0, MAX_EQUIPPED_SPELLS);
      this.state.stats = {
        totalDamageDealt: 0,
        totalLinesCompleted: 0,
        bestHand: null,
        maxCombo: 0,
        battlesWon: 0,
      };
      this.state.phase = PHASES.TOWN;
      this.saveProgress();
      this.emit('stateChange');
    }

    getCurrentFloor() {
      return DUNGEON_FLOORS[this.state.floorIndex] || DUNGEON_FLOORS[0];
    }

    enterDungeonFloor(floorIndex) {
      if (this.state.phase !== PHASES.TOWN) return false;
      if (floorIndex < 0 || floorIndex > this.state.maxUnlockedFloor) return false;
      this.state.floorIndex = floorIndex;
      this.state.encounterIndex = 0;
      this.startCurrentEncounter();
      return true;
    }

    returnToTown() {
      this.runToken++;
      this.state.battleReward = null;
      this.state.stagedPlacements = [];
      this.state.swapFirstCell = null;
      this.state.activeLines = [];
      this.state.highlightedLineCells = new Set();
      this.state.playerStatus = { poison: 0, burn: 0 };
      this.state.phase = PHASES.TOWN;
      this.saveProgress();
      this.emit('sfx', 'select');
      this.emit('stateChange');
      return true;
    }

    proceedNextBattle() {
      if (this.state.phase !== PHASES.BATTLE_VICTORY) return false;
      const floor = this.getCurrentFloor();
      this.state.battleReward = null;

      if (this.state.encounterIndex < floor.encounters.length - 1) {
        this.state.encounterIndex++;
        this.startCurrentEncounter();
        return true;
      }

      // Floor boss cleared!
      if (this.state.floorIndex >= DUNGEON_FLOORS.length - 1) {
        this.state.phase = PHASES.VICTORY;
        this.emit('sfx', 'victory');
        this.saveProgress();
        this.emit('stateChange');
        return true;
      }

      this.state.floorIndex++;
      this.state.encounterIndex = 0;
      this.state.maxUnlockedFloor = Math.max(this.state.maxUnlockedFloor, this.state.floorIndex);
      this.startCurrentEncounter();
      return true;
    }

    // =========================================================================
    // Town Actions (Shop, Loadout, Inn)
    // =========================================================================

    buyOrEquipWeapon(weaponId) {
      if (this.state.phase !== PHASES.TOWN) return false;
      const weapon = getWeaponById(weaponId);

      if (!this.state.ownedWeapons.has(weapon.id)) {
        if (this.state.gold < weapon.price) return false;
        this.state.gold -= weapon.price;
        this.state.ownedWeapons.add(weapon.id);
        this.emit('sfx', 'coin');
      } else {
        this.emit('sfx', 'select');
      }

      const idx = this.state.equippedWeapons.indexOf(weapon.id);
      if (idx !== -1) {
        if (this.state.equippedWeapons.length > 1) {
          this.state.equippedWeapons.splice(idx, 1);
          if (!this.state.equippedWeapons.includes(this.state.activeWeaponId)) {
            this.state.activeWeaponId = this.state.equippedWeapons[0];
          }
        }
      } else if (this.state.equippedWeapons.length < MAX_EQUIPPED_WEAPONS) {
        this.state.equippedWeapons.push(weapon.id);
        this.state.activeWeaponId = weapon.id;
      } else {
        this.state.equippedWeapons[MAX_EQUIPPED_WEAPONS - 1] = weapon.id;
        this.state.activeWeaponId = weapon.id;
      }

      this.saveProgress();
      this.emit('stateChange');
      return true;
    }

    buyOrEquipShield(shieldId) {
      if (this.state.phase !== PHASES.TOWN) return false;
      const shield = getShieldById(shieldId);
      if (!this.state.ownedShields.has(shield.id)) {
        if (this.state.gold < shield.price) return false;
        this.state.gold -= shield.price;
        this.state.ownedShields.add(shield.id);
        this.emit('sfx', 'coin');
      } else {
        this.emit('sfx', 'select');
      }
      this.state.shieldId = shield.id;
      this.saveProgress();
      this.emit('stateChange');
      return true;
    }

    buyOrEquipSpell(spellId) {
      if (this.state.phase !== PHASES.TOWN) return false;
      const spell = getSpellById(spellId);
      if (!this.state.ownedSpells.has(spell.id)) {
        if (this.state.gold < spell.price) return false;
        this.state.gold -= spell.price;
        this.state.ownedSpells.add(spell.id);
        this.emit('sfx', 'coin');
      } else {
        this.emit('sfx', 'select');
      }

      const idx = this.state.equippedSpells.indexOf(spell.id);
      if (idx !== -1) {
        if (this.state.equippedSpells.length > 1) {
          this.state.equippedSpells.splice(idx, 1);
        }
      } else if (this.state.equippedSpells.length < MAX_EQUIPPED_SPELLS) {
        this.state.equippedSpells.push(spell.id);
      } else {
        this.state.equippedSpells[MAX_EQUIPPED_SPELLS - 1] = spell.id;
      }

      this.saveProgress();
      this.emit('stateChange');
      return true;
    }

    restAtInn() {
      if (this.state.phase !== PHASES.TOWN) return false;
      if (this.state.playerHp >= this.state.playerMaxHp) return false;
      if (this.state.gold < INN_REST_COST) return false;
      this.state.gold -= INN_REST_COST;
      this.state.playerHp = this.state.playerMaxHp;
      this.emit('sfx', 'heal');
      this.saveProgress();
      this.emit('stateChange');
      return true;
    }

    upgradeMaxHp() {
      if (this.state.phase !== PHASES.TOWN) return false;
      if (this.state.gold < HP_UP_COST) return false;
      this.state.gold -= HP_UP_COST;
      this.state.playerMaxHp += HP_UP_AMOUNT;
      this.state.playerHp = Math.min(this.state.playerMaxHp, this.state.playerHp + HP_UP_AMOUNT);
      this.emit('sfx', 'coin');
      this.saveProgress();
      this.emit('stateChange');
      return true;
    }

    // =========================================================================
    // Battle Initialization & Live Preview
    // =========================================================================

    startCurrentEncounter() {
      this.runToken++;
      const floor = this.getCurrentFloor();
      const monsterId = floor.encounters[this.state.encounterIndex] || floor.encounters[0];
      const monster = getMonsterById(monsterId);

      const freshDeck = Poker.shuffleDeck(Poker.createDeck());
      const board = createEmptyBoard();
      for (let r = 1; r <= 3; r++) {
        for (let c = 1; c <= 3; c++) {
          board[r][c] = freshDeck.pop();
        }
      }

      // Reset per-battle spell uses
      const uses = {};
      this.state.equippedSpells.forEach((id) => {
        uses[id] = getSpellById(id).usesPerBattle;
      });

      this.state.monster = monster;
      this.state.monsterHp = monster.maxHp;
      this.state.spellUsesLeft = uses;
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
      this.state.statusMessage = `${floor.code} ${monster.nameKo} 출현! 카드 2장을 배치하세요`;

      if (!this.state.equippedWeapons.includes(this.state.activeWeaponId)) {
        this.state.activeWeaponId = this.state.equippedWeapons[0];
      }

      this.saveProgress();
      this.emit('sfx', 'select');
      this.emit('stateChange');
    }

    computeStagedPreview() {
      if (this.state.phase !== PHASES.PLAYER_TURN || this.state.stagedPlacements.length !== 2) {
        return null;
      }

      const completed = Poker.findNewlyCompletedLines(this.state.board, this.state.scoredLines);
      const weapon = getWeaponById(this.state.activeWeaponId);
      const armor = this.state.monster.armor || 0;

      let rawDamage = 0;
      let coinGain = 0;
      const lines = completed.map((item) => {
        const dmg = getWeaponLineDamage(weapon, item.evaluation);
        rawDamage += dmg;
        coinGain += HAND_COIN_GAIN[item.evaluation.id] || 1;
        const statusProc = weapon.inflictStatus ? weapon.inflictStatus(item.evaluation) : null;
        return { line: item.line, evaluation: item.evaluation, damage: dmg, statusProc };
      });

      const comboBonus = lines.length >= 2 ? (weapon.comboBonus || 0) : 0;
      const totalBeforeArmor = rawDamage + comboBonus;
      const finalDamage = lines.length > 0 ? Math.max(1, totalBeforeArmor - armor) : 0;

      return {
        weapon,
        lines,
        rawDamage,
        comboBonus,
        finalDamage,
        coinGain,
      };
    }

    getSnapshot() {
      const s = this.state;
      const floor = this.getCurrentFloor();
      return {
        phase: s.phase,
        floorIndex: s.floorIndex,
        maxUnlockedFloor: s.maxUnlockedFloor,
        totalFloors: DUNGEON_FLOORS.length,
        floor,
        encounterIndex: s.encounterIndex,
        encounterTotal: floor.encounters.length,
        battleReward: s.battleReward,

        monster: s.monster,
        monsterHp: s.monsterHp,
        playerHp: s.playerHp,
        playerMaxHp: s.playerMaxHp,
        gold: s.gold,

        equippedWeapons: s.equippedWeapons.map(getWeaponById),
        activeWeapon: getWeaponById(s.activeWeaponId),
        activeWeaponId: s.activeWeaponId,
        shield: getShieldById(s.shieldId),
        shieldId: s.shieldId,
        equippedSpells: s.equippedSpells.map(getSpellById),
        spellUsesLeft: Object.assign({}, s.spellUsesLeft),
        ownedWeapons: new Set(s.ownedWeapons),
        ownedShields: new Set(s.ownedShields),
        ownedSpells: new Set(s.ownedSpells),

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
        preview: this.computeStagedPreview(),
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
    // Player Combat Inputs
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
          this.state.statusMessage = `${preview.weapon.nameKo}: ${names} → ${preview.finalDamage} 피해`;
        } else {
          this.state.statusMessage = '완성된 5장 줄 없음 — 취소하거나 턴 종료';
        }
      }
    }

    selectHandCard(handIndex) {
      if (this.state.phase !== PHASES.PLAYER_TURN) return false;
      if (this.state.stagedPlacements.length >= 2) return false;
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
        const tmp = this.state.board[first.r][first.c];
        this.state.board[first.r][first.c] = this.state.board[r][c];
        this.state.board[r][c] = tmp;
        this.state.spellUsesLeft.SWAP_BOARD = Math.max(0, (this.state.spellUsesLeft.SWAP_BOARD || 1) - 1);
        this.state.swapFirstCell = null;
        this.state.phase = PHASES.PLAYER_TURN;
        this.state.statusMessage = '보드 카드 교체 완료! 카드 2장을 배치하세요';
        this.emit('skillUsed', { skillId: 'SWAP_BOARD' });
        this.emit('sfx', 'redraw');
        this.emit('stateChange');
        return true;
      }

      if (this.state.phase !== PHASES.PLAYER_TURN) return false;

      const stagedIdx = this.state.stagedPlacements.findIndex((p) => p.r === r && p.c === c);
      if (stagedIdx !== -1) {
        return this.undoSpecificStagedCard(stagedIdx);
      }

      if (this.state.board[r][c] !== null) return false;
      if (this.state.stagedPlacements.length >= 2) return false;
      if (this.state.selectedHandIndex === null) {
        this.state.statusMessage = '먼저 아래 손패에서 카드를 선택하세요';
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
        this.state.statusMessage = '1/2장 배치됨 — 1장 더 배치하거나 탭하여 취소';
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
          ? '1/2장 배치됨 — 다른 빈 칸을 선택하세요'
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
      this.state.statusMessage = '공격!';
      this.emit('stateChange');
      this.resolvePlayerTurn(this.runToken);
      return true;
    }

    castSpell(spellId) {
      if (spellId === 'SWAP_BOARD' && this.state.phase === PHASES.SWAP_SELECT) {
        this.state.phase = PHASES.PLAYER_TURN;
        this.state.swapFirstCell = null;
        this.state.statusMessage = '보드 교체 취소됨';
        this.emit('sfx', 'undo');
        this.emit('stateChange');
        return true;
      }

      if (this.state.phase !== PHASES.PLAYER_TURN) return false;
      if (!this.state.equippedSpells.includes(spellId)) return false;
      const left = this.state.spellUsesLeft[spellId] || 0;
      if (left <= 0) return false;

      const spell = getSpellById(spellId);

      if (spellId === 'SWAP_BOARD') {
        this.returnAllStagedCards();
        this.state.phase = PHASES.SWAP_SELECT;
        this.state.swapFirstCell = null;
        this.state.statusMessage = '보드에서 맞바꿀 카드 2장을 차례로 탭하세요';
        this.emit('sfx', 'select');
        this.emit('stateChange');
        return true;
      }

      if (spellId === 'REDRAW') {
        this.returnAllStagedCards();
        this.state.spellUsesLeft[spellId] = left - 1;
        while (this.state.playerHand.length > 0) {
          this.state.discardPile.push(this.state.playerHand.pop());
        }
        this.state.playerHand = this.drawCards(4);
        this.state.statusMessage = '손패 4장을 새로 뽑았습니다';
        this.emit('skillUsed', { skillId: 'REDRAW' });
        this.emit('sfx', 'redraw');
        this.emit('stateChange');
        return true;
      }

      if (spellId === 'HEAL') {
        const hasDebuff = this.state.playerStatus.poison > 0 || this.state.playerStatus.burn > 0;
        if (this.state.playerHp >= this.state.playerMaxHp && !hasDebuff) return false;
        this.state.spellUsesLeft[spellId] = left - 1;
        const before = this.state.playerHp;
        this.state.playerHp = Math.min(this.state.playerMaxHp, this.state.playerHp + spell.healAmount);
        const healed = this.state.playerHp - before;
        this.state.playerStatus.poison = 0;
        this.state.playerStatus.burn = 0;
        this.state.statusMessage = hasDebuff ? `치유! +${healed} & 상태이상 해제` : `치유! 체력 +${healed}`;
        this.emit('skillUsed', { skillId: 'HEAL', amount: healed, cleansed: hasDebuff });
        this.emit('sfx', 'heal');
        this.emit('stateChange');
        return true;
      }

      if (spellId === 'POISON_MIST') {
        this.state.spellUsesLeft[spellId] = left - 1;
        const dmg = spell.damage;
        this.state.monsterHp = Math.max(0, this.state.monsterHp - dmg);
        this.state.monsterStatus.poison = Math.max(this.state.monsterStatus.poison, spell.poisonTurns);
        this.state.stats.totalDamageDealt += dmg;
        this.state.statusMessage = `맹독 안개! ${dmg} 피해 + 독 ${spell.poisonTurns}턴`;
        this.emit('skillUsed', { skillId: 'POISON_MIST', amount: dmg });
        this.emit('damageApplied', { target: 'monster', amount: dmg });
        this.emit('sfx', 'fireball');
        if (this.state.monsterHp <= 0) this.handleMonsterDefeated();
        else this.emit('stateChange');
        return true;
      }

      if (spellId === 'LIGHTNING') {
        this.state.spellUsesLeft[spellId] = left - 1;
        const dmg = spell.damage;
        this.state.monsterHp = Math.max(0, this.state.monsterHp - dmg);
        this.state.monsterStatus.stun = Math.max(this.state.monsterStatus.stun, spell.stunTurns);
        this.state.stats.totalDamageDealt += dmg;
        this.state.statusMessage = `번개 낙하! ${dmg} 고정 피해 + 적 기절!`;
        this.emit('skillUsed', { skillId: 'LIGHTNING', amount: dmg });
        this.emit('damageApplied', { target: 'monster', amount: dmg });
        this.emit('sfx', 'fireball');
        if (this.state.monsterHp <= 0) this.handleMonsterDefeated();
        else this.emit('stateChange');
        return true;
      }

      return false;
    }

    // =========================================================================
    // Turn Resolution Pipelines
    // =========================================================================

    handleMonsterDefeated() {
      const floor = this.getCurrentFloor();
      const isBoss = this.state.encounterIndex === floor.encounters.length - 1;
      const isFinalBoss = isBoss && this.state.floorIndex >= DUNGEON_FLOORS.length - 1;
      const reward = this.state.monster.goldReward;

      this.state.gold += reward;
      this.state.stats.battlesWon++;
      if (isBoss && !isFinalBoss) {
        this.state.maxUnlockedFloor = Math.max(this.state.maxUnlockedFloor, this.state.floorIndex + 1);
      }

      this.state.stagedPlacements = [];
      this.state.activeLines = [];
      this.state.highlightedLineCells = new Set();
      this.state.highlightOwner = null;
      this.state.battleReward = {
        floorCode: floor.code,
        monsterName: this.state.monster.nameKo,
        goldEarned: reward,
        isBoss,
        isFinalBoss,
        nextFloorCode: !isFinalBoss && isBoss ? DUNGEON_FLOORS[this.state.floorIndex + 1].code : null,
      };
      this.state.phase = PHASES.BATTLE_VICTORY;
      this.state.statusMessage = `${this.state.monster.nameKo} 처치! +${reward}G`;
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
        this.state.statusMessage = `${this.state.monster.nameKo} ${tag} -${tickDmg}`;
        this.emit('damageApplied', { target: 'monster', amount: tickDmg });
      } else {
        this.state.playerHp = Math.max(0, this.state.playerHp - tickDmg);
        this.state.statusMessage = `상태이상 ${tag} -${tickDmg}`;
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
        let coinGain = 0;
        const results = completed.map((item) => {
          this.state.scoredLines.add(item.line.id);
          const dmg = getWeaponLineDamage(weapon, item.evaluation);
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
          this.state.statusMessage = `${lr.evaluation.nameKo}! ${lr.damage} 피해`;

          this.emit('lineScored', {
            owner: 'player',
            line: lr.line,
            evaluation: lr.evaluation,
            damage: lr.damage,
            bonusLabel: weapon.nameKo,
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
          this.state.statusMessage = `${results.length}연속 콤보! 총 ${totalBeforeArmor} 피해`;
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
        this.state.gold += coinGain;
        this.emit('damageApplied', { target: 'monster', amount: finalDamage });

        if (weapon.lifestealPct > 0 && finalDamage > 0) {
          const steal = Math.max(1, Math.round(finalDamage * weapon.lifestealPct));
          const before = this.state.playerHp;
          this.state.playerHp = Math.min(this.state.playerMaxHp, this.state.playerHp + steal);
          if (this.state.playerHp > before) {
            this.emit('skillUsed', { skillId: 'LIFESTEAL', amount: this.state.playerHp - before });
          }
        }
      } else {
        this.state.statusMessage = '완성 줄 없음 — 턴 종료';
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
      if (need > 0) this.state.playerHand = this.state.playerHand.concat(this.drawCards(need));

      await this.resetBoardIfFull(token);
      if (token !== this.runToken) return;

      if (this.state.monsterStatus.stun > 0) {
        this.state.monsterStatus.stun--;
        this.state.statusMessage = `⚡ ${this.state.monster.nameKo} 기절! 턴 스킵`;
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
      this.state.statusMessage = `${this.state.monster.nameKo} 카드 배치 (1/2)...`;
      this.emit('sfx', 'place');
      this.emit('stateChange');

      await this.delay(this.timing.enemyBetweenCardsMs);
      if (token !== this.runToken) return;

      this.state.board[p2.r][p2.c] = p2.card;
      this.state.recentEnemyCells = [{ r: p1.r, c: p1.c }, { r: p2.r, c: p2.c }];
      this.state.phase = PHASES.RESOLVING_ENEMY;
      this.state.statusMessage = `${this.state.monster.nameKo} 족보 판정...`;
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
          this.state.statusMessage = `적 공격! ${item.evaluation.nameKo} (${dmg})`;

          this.emit('lineScored', {
            owner: 'enemy',
            line: item.line,
            evaluation: item.evaluation,
            damage: dmg,
            bonusLabel: null,
          });
          this.emit('sfx', 'enemyHit');
          this.emit('stateChange');

          await this.delay(this.timing.lineHighlightMs);
          if (token !== this.runToken) return;
        }

        if (completed.length >= 2) {
          this.state.activeLines = completed.map((c) => ({ line: c.line, owner: 'enemy' }));
          this.emit('comboTriggered', { owner: 'enemy', count: completed.length, totalDamage: rawEnemyDamage });
          this.emit('stateChange');
          await this.delay(this.timing.comboPauseMs);
          if (token !== this.runToken) return;
        }

        const totalDef = shield.defense + (highestEnemyRank >= 2 ? (shield.highHandBonusDef || 0) : 0);
        const blocked = Math.min(rawEnemyDamage, totalDef);
        const netDamage = Math.max(0, rawEnemyDamage - totalDef);
        this.state.playerHp = Math.max(0, this.state.playerHp - netDamage);
        this.emit('damageApplied', { target: 'player', amount: netDamage, blocked });

        const onHit = this.state.monster.onHitStatus;
        if (onHit && netDamage > 0 && Math.random() < onHit.chance) {
          if (!(onHit.type === 'poison' && shield.immunePoison)) {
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
        this.state.statusMessage = `${this.state.monster.nameKo}: 완성 줄 없음`;
        this.emit('stateChange');
        await this.delay(this.timing.noLinePauseMs);
        if (token !== this.runToken) return;
      }

      this.state.activeLines = [];
      this.state.highlightedLineCells = new Set();
      this.state.highlightOwner = null;

      if (this.state.playerHp <= 0) {
        this.state.phase = PHASES.GAME_OVER;
        this.state.statusMessage = '쓰러졌습니다...';
        this.clearSavedRun();
        this.emit('sfx', 'gameOver');
        this.emit('stateChange');
        return;
      }

      await this.applyStatusTick('player', token);
      if (token !== this.runToken) return;
      if (this.state.playerHp <= 0) {
        this.state.phase = PHASES.GAME_OVER;
        this.state.statusMessage = '쓰러졌습니다...';
        this.clearSavedRun();
        this.emit('sfx', 'gameOver');
        this.emit('stateChange');
        return;
      }

      const enemyNeed = Math.max(0, 4 - this.state.enemyHand.length);
      if (enemyNeed > 0) this.state.enemyHand = this.state.enemyHand.concat(this.drawCards(enemyNeed));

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
      this.state.statusMessage = '당신의 턴 — 카드 2장을 배치하세요';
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
