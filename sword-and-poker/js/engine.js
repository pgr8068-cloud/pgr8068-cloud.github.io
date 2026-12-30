/**
 * Sword & Poker — Turn State Machine & Core Game Engine
 * Strict FSM:
 *   TITLE -> PLAYER_TURN -> RESOLVING_PLAYER -> ENEMY_TURN -> RESOLVING_ENEMY
 *         -> (STAGE_CLEAR | VICTORY | GAME_OVER)
 */
(function (root) {
  'use strict';

  const isNode = typeof module !== 'undefined' && module.exports;
  const Poker = isNode ? require('./poker.js') : root.SNP.Poker;
  const Data = isNode ? require('./data.js') : root.SNP.Data;
  const AI = isNode ? require('./ai.js') : root.SNP.AI;

  const { PHASES, SKILLS, MONSTERS, PLAYER_MAX_HP, STAGE_CLEAR_HEAL, getWeaponById } = Data;

  function createEmptyBoard() {
    return Array.from({ length: 5 }, () => Array(5).fill(null));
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
          enemyThinkMs: 420,
          enemyBetweenCardsMs: 440,
          boardResetMs: 700,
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

    resetToTitle() {
      this.runToken++;
      this.state = {
        phase: PHASES.TITLE,
        stageIndex: 0,
        monster: MONSTERS[0],
        monsterHp: MONSTERS[0].maxHp,
        playerHp: PLAYER_MAX_HP,
        playerMaxHp: PLAYER_MAX_HP,
        weaponId: Data.WEAPONS[0].id,
        board: createEmptyBoard(),
        scoredLines: new Set(),
        deck: [],
        discardPile: [],
        playerHand: [],
        enemyHand: [],
        selectedHandIndex: null,
        stagedPlacements: [], // [{ card, r, c, originalHandIndex }]
        recentEnemyCells: [], // [{ r, c }]
        highlightedLineCells: new Set(),
        highlightOwner: null, // 'player' | 'enemy'
        skillCooldowns: { REDRAW: 0, HEAL: 0 },
        turnNumber: 1,
        statusMessage: '무기를 선택하고 던전에 입장하세요!',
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
        weapon: getWeaponById(s.weaponId),
        weaponId: s.weaponId,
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
        stats: Object.assign({}, s.stats),
      };
    }

    setWeapon(weaponId) {
      const weapon = getWeaponById(weaponId);
      this.state.weaponId = weapon.id;
      this.emit('stateChange');
    }

    startNewRun(weaponId) {
      this.runToken++;
      if (weaponId) {
        this.state.weaponId = getWeaponById(weaponId).id;
      }
      this.state.playerHp = PLAYER_MAX_HP;
      this.state.playerMaxHp = PLAYER_MAX_HP;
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

    proceedToNextStage(newWeaponId) {
      if (this.state.phase !== PHASES.STAGE_CLEAR) return;
      if (newWeaponId) {
        this.state.weaponId = getWeaponById(newWeaponId).id;
      }
      const nextStage = this.state.stageIndex + 1;
      if (nextStage >= MONSTERS.length) {
        this.state.phase = PHASES.VICTORY;
        this.emit('stateChange');
        return;
      }
      this.state.playerHp = Math.min(this.state.playerMaxHp, this.state.playerHp + STAGE_CLEAR_HEAL);
      this.setupStage(nextStage);
    }

    setupStage(stageIndex) {
      this.runToken++;
      const monster = MONSTERS[stageIndex];
      const freshDeck = Poker.shuffleDeck(Poker.createDeck());

      const board = createEmptyBoard();
      // Deal 9 random cards into center 3x3 (r=1..3, c=1..3)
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
      this.state.skillCooldowns = { REDRAW: 0, HEAL: 0 };
      this.state.turnNumber = 1;
      this.state.phase = PHASES.PLAYER_TURN;
      this.state.statusMessage = '당신의 턴 — 카드 2장을 빈 칸에 배치하세요';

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
      // Fallback: collect all cards currently in play and build deck from remaining cards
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

      this.state.statusMessage = '보드 25칸 완성! 새 덱으로 중앙 3x3 리셋';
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

      // Tapping the 1st staged card cancels it back into hand
      if (this.state.stagedPlacements.length === 1) {
        const first = this.state.stagedPlacements[0];
        if (first.r === r && first.c === c) {
          return this.undoStagedCard();
        }
      }

      // Otherwise, place selected card into empty cell
      if (this.state.board[r][c] !== null) return false;
      if (this.state.selectedHandIndex === null) {
        this.state.statusMessage = '먼저 아래 손패에서 카드를 선택하세요!';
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
        this.state.statusMessage = '1/2 배치됨 — 1장 더 놓거나 방금 둔 카드를 탭해 취소';
        this.emit('stateChange');
        return true;
      }

      // 2 cards placed -> lock input immediately and resolve turn!
      this.state.phase = PHASES.RESOLVING_PLAYER;
      this.state.statusMessage = '족보 판정 중...';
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
        // Return staged card if any so player gets a full fresh 4-card hand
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
        if (this.state.playerHp >= this.state.playerMaxHp) {
          this.state.statusMessage = 'HP가 이미 가득 차 있습니다!';
          this.emit('stateChange');
          return false;
        }
        const before = this.state.playerHp;
        this.state.playerHp = Math.min(this.state.playerMaxHp, this.state.playerHp + SKILLS.HEAL.healAmount);
        const healed = this.state.playerHp - before;
        this.state.skillCooldowns.HEAL = SKILLS.HEAL.cooldown;
        this.state.statusMessage = `회복 마법! HP +${healed} 회복`;
        this.emit('skillUsed', { skillId: 'HEAL', amount: healed });
        this.emit('sfx', 'heal');
        this.emit('stateChange');
        return true;
      }

      return false;
    }

    // =========================================================================
    // Turn Resolution Pipelines
    // =========================================================================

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
          return {
            line: item.line,
            evaluation: item.evaluation,
            damage: weaponBonus.damage,
            bonusLabel: weaponBonus.label,
          };
        });

        // Track stats
        this.state.stats.totalLinesCompleted += lineResults.length;
        if (lineResults.length > this.state.stats.maxCombo) {
          this.state.stats.maxCombo = lineResults.length;
        }

        // Sequentially highlight each completed line
        for (let i = 0; i < lineResults.length; i++) {
          const lr = lineResults[i];
          totalDamage += lr.damage;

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
          this.state.statusMessage = `${lr.evaluation.nameEn}! ${lr.damage} DMG`;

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

        // Apply Combo bonus if 2+ lines completed simultaneously
        if (lineResults.length >= 2) {
          const comboBonus = weapon.applyComboBonus(lineResults.length);
          totalDamage += comboBonus.bonus;
          this.state.statusMessage = `${lineResults.length}x COMBO! 총 ${totalDamage} DMG!`;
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

        // Apply total damage to monster
        this.state.monsterHp = Math.max(0, this.state.monsterHp - totalDamage);
        this.state.stats.totalDamageDealt += totalDamage;
        this.emit('damageApplied', { target: 'monster', amount: totalDamage });
      } else {
        this.state.statusMessage = '완성된 5장 줄 없음 — 턴 종료';
        this.emit('stateChange');
        await this.delay(this.timing.noLinePauseMs);
        if (token !== this.runToken) return;
      }

      // Clear temporary visual highlights & staged list
      this.state.stagedPlacements = [];
      this.state.highlightedLineCells = new Set();
      this.state.highlightOwner = null;

      // Check monster defeat
      if (this.state.monsterHp <= 0) {
        if (this.state.stageIndex >= MONSTERS.length - 1) {
          this.state.phase = PHASES.VICTORY;
          this.state.statusMessage = '모든 스테이지 정복! 최종 승리!';
          this.emit('sfx', 'victory');
        } else {
          this.state.phase = PHASES.STAGE_CLEAR;
          this.state.statusMessage = `${this.state.monster.nameKo} 처치! 보상을 선택하세요`;
          this.emit('sfx', 'victory');
        }
        this.emit('stateChange');
        return;
      }

      // Refill player hand to 4 cards
      const need = Math.max(0, 4 - this.state.playerHand.length);
      if (need > 0) {
        this.state.playerHand = this.state.playerHand.concat(this.drawCards(need));
      }

      // Check board reset if all 25 cells are full
      await this.resetBoardIfFull(token);
      if (token !== this.runToken) return;

      // Transition to ENEMY_TURN
      this.state.phase = PHASES.ENEMY_TURN;
      this.state.statusMessage = `${this.state.monster.nameKo}의 턴...`;
      this.emit('stateChange');
      this.runEnemyTurn(token);
    }

    async runEnemyTurn(token) {
      await this.delay(this.timing.enemyThinkMs);
      if (token !== this.runToken) return;

      // Ensure enemy has at least 2 cards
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
        // Failsafe if board somehow had <2 empties
        await this.resetBoardIfFull(token);
        if (token !== this.runToken) return;
        this.beginNextPlayerTurn();
        return;
      }

      // Remove chosen 2 cards from enemyHand cleanly (remove higher index first)
      const [p1, p2] = move.placements;
      const indicesDesc = [p1.handIndex, p2.handIndex].sort((a, b) => b - a);
      indicesDesc.forEach((idx) => this.state.enemyHand.splice(idx, 1));

      // Place card 1
      this.state.board[p1.r][p1.c] = p1.card;
      this.state.recentEnemyCells = [{ r: p1.r, c: p1.c }];
      this.state.statusMessage = `${this.state.monster.nameKo}가 카드를 배치 중 (1/2)...`;
      this.emit('sfx', 'place');
      this.emit('stateChange');

      await this.delay(this.timing.enemyBetweenCardsMs);
      if (token !== this.runToken) return;

      // Place card 2
      this.state.board[p2.r][p2.c] = p2.card;
      this.state.recentEnemyCells = [
        { r: p1.r, c: p1.c },
        { r: p2.r, c: p2.c },
      ];
      this.state.phase = PHASES.RESOLVING_ENEMY;
      this.state.statusMessage = `${this.state.monster.nameKo}의 족보 판정 중...`;
      this.emit('sfx', 'place');
      this.emit('stateChange');

      await this.delay(this.timing.playerPreResolveMs);
      if (token !== this.runToken) return;

      const completed = Poker.findNewlyCompletedLines(this.state.board, this.state.scoredLines);
      let totalEnemyDamage = 0;
      const mult = this.state.monster.atkMultiplier;

      if (completed.length > 0) {
        for (let i = 0; i < completed.length; i++) {
          const item = completed[i];
          this.state.scoredLines.add(item.line.id);
          const dmg = Math.max(1, Math.round(item.evaluation.baseDamage * mult));
          totalEnemyDamage += dmg;

          this.state.highlightedLineCells = new Set(
            item.line.cells.map((cell) => cell.r + ',' + cell.c)
          );
          this.state.highlightOwner = 'enemy';
          this.state.statusMessage = `적 공격! ${item.evaluation.nameEn} (${dmg} DMG)`;

          this.emit('lineScored', {
            owner: 'enemy',
            line: item.line,
            evaluation: item.evaluation,
            damage: dmg,
            bonusLabel: mult !== 1 ? `공격력 x${mult}` : null,
            index: i,
            totalLines: completed.length,
          });
          this.emit('sfx', 'enemyHit');
          this.emit('stateChange');

          await this.delay(this.timing.lineHighlightMs);
          if (token !== this.runToken) return;
        }

        if (completed.length >= 2) {
          this.state.statusMessage = `적 ${completed.length}x COMBO! 총 ${totalEnemyDamage} 피해!`;
          this.emit('comboTriggered', {
            owner: 'enemy',
            count: completed.length,
            totalDamage: totalEnemyDamage,
            bonusLabel: null,
          });
          this.emit('stateChange');
          await this.delay(this.timing.comboPauseMs);
          if (token !== this.runToken) return;
        }

        this.state.playerHp = Math.max(0, this.state.playerHp - totalEnemyDamage);
        this.emit('damageApplied', { target: 'player', amount: totalEnemyDamage });
      } else {
        this.state.statusMessage = `${this.state.monster.nameKo}: 완성된 줄 없음`;
        this.emit('stateChange');
        await this.delay(this.timing.noLinePauseMs);
        if (token !== this.runToken) return;
      }

      this.state.highlightedLineCells = new Set();
      this.state.highlightOwner = null;

      // Check Game Over
      if (this.state.playerHp <= 0) {
        this.state.phase = PHASES.GAME_OVER;
        this.state.statusMessage = '쓰러졌습니다... 다시 도전하세요!';
        this.emit('sfx', 'gameOver');
        this.emit('stateChange');
        return;
      }

      // Refill enemy hand to 4
      const enemyNeed = Math.max(0, 4 - this.state.enemyHand.length);
      if (enemyNeed > 0) {
        this.state.enemyHand = this.state.enemyHand.concat(this.drawCards(enemyNeed));
      }

      // Check board reset if all 25 cells are full
      await this.resetBoardIfFull(token);
      if (token !== this.runToken) return;

      this.beginNextPlayerTurn();
    }

    beginNextPlayerTurn() {
      // Tick skill cooldowns
      if (this.state.skillCooldowns.REDRAW > 0) this.state.skillCooldowns.REDRAW--;
      if (this.state.skillCooldowns.HEAL > 0) this.state.skillCooldowns.HEAL--;
      this.state.turnNumber++;
      this.state.phase = PHASES.PLAYER_TURN;
      this.state.selectedHandIndex = null;
      this.state.statusMessage = '당신의 턴 — 카드 2장을 빈 칸에 배치하세요';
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
