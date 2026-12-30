'use strict';

const assert = require('assert');
const Poker = require('../js/poker.js');
const Data = require('../js/data.js');
const AI = require('../js/ai.js');
const { GameEngine } = require('../js/engine.js');

function card(rank, suit) {
  const r = Poker.normalizeRank(rank);
  const s = Poker.normalizeSuit(suit);
  return { id: r + s, rank: r, suit: s };
}

let passed = 0;
let failed = 0;

function test(name, fn) {
  try {
    fn();
    console.log(`  [PASS] ${name}`);
    passed++;
  } catch (err) {
    console.error(`  [FAIL] ${name}: ${err.message}`);
    failed++;
  }
}

async function testAsync(name, fn) {
  try {
    await fn();
    console.log(`  [PASS] ${name}`);
    passed++;
  } catch (err) {
    console.error(`  [FAIL] ${name}: ${err.message}`);
    failed++;
  }
}

async function run() {
  console.log('\n=== 1. evaluatePokerHand — 10 Canonical Hands & Edge Cases ===');

  const pokerCases = [
    {
      label: '로열 플러시 (10-J-Q-K-A, ♠)',
      cards: [card(10, 'S'), card('J', 'S'), card('Q', 'S'), card('K', 'S'), card('A', 'S')],
      expectedId: 'ROYAL_FLUSH',
      expectedDmg: 120,
      expectedHigh: 14,
      expectedWheel: false,
    },
    {
      label: '로열 플러시 비정렬 입력 (A-10-K-J-Q, ♥)',
      cards: [card('A', 'H'), card(10, 'H'), card('K', 'H'), card('J', 'H'), card('Q', 'H')],
      expectedId: 'ROYAL_FLUSH',
      expectedDmg: 120,
      expectedHigh: 14,
      expectedWheel: false,
    },
    {
      label: '스트레이트 플러시 일반 (5-6-7-8-9, ♦)',
      cards: [card(5, 'D'), card(6, 'D'), card(7, 'D'), card(8, 'D'), card(9, 'D')],
      expectedId: 'STRAIGHT_FLUSH',
      expectedDmg: 90,
      expectedHigh: 9,
      expectedWheel: false,
    },
    {
      label: '스트레이트 플러시 백스트레이트 / 스틸 휠 (A-2-3-4-5, ♣)',
      cards: [card('A', 'C'), card(2, 'C'), card(3, 'C'), card(4, 'C'), card(5, 'C')],
      expectedId: 'STRAIGHT_FLUSH',
      expectedDmg: 90,
      expectedHigh: 5,
      expectedWheel: true,
    },
    {
      label: '포카드 (9-9-9-9-K)',
      cards: [card(9, 'S'), card(9, 'H'), card(9, 'D'), card(9, 'C'), card('K', 'S')],
      expectedId: 'FOUR_OF_A_KIND',
      expectedDmg: 60,
      expectedHigh: 9,
      expectedWheel: false,
    },
    {
      label: '풀하우스 (Q-Q-Q-7-7)',
      cards: [card('Q', 'S'), card('Q', 'H'), card('Q', 'D'), card(7, 'C'), card(7, 'S')],
      expectedId: 'FULL_HOUSE',
      expectedDmg: 40,
      expectedHigh: 12,
      expectedWheel: false,
    },
    {
      label: '플러시 (2-5-9-J-K, ♥)',
      cards: [card(2, 'H'), card(5, 'H'), card(9, 'H'), card('J', 'H'), card('K', 'H')],
      expectedId: 'FLUSH',
      expectedDmg: 30,
      expectedHigh: 13,
      expectedWheel: false,
    },
    {
      label: '스트레이트 로열/브로드웨이 비동일무늬 (10-J-Q-K-A)',
      cards: [card(10, 'S'), card('J', 'H'), card('Q', 'D'), card('K', 'C'), card('A', 'S')],
      expectedId: 'STRAIGHT',
      expectedDmg: 25,
      expectedHigh: 14,
      expectedWheel: false,
    },
    {
      label: '스트레이트 백스트레이트 / 휠 (A-2-3-4-5)',
      cards: [card('A', 'S'), card(2, 'H'), card(3, 'D'), card(4, 'C'), card(5, 'S')],
      expectedId: 'STRAIGHT',
      expectedDmg: 25,
      expectedHigh: 5,
      expectedWheel: true,
    },
    {
      label: '스트레이트 일반 (6-7-8-9-10)',
      cards: [card(6, 'S'), card(7, 'H'), card(8, 'D'), card(9, 'C'), card(10, 'S')],
      expectedId: 'STRAIGHT',
      expectedDmg: 25,
      expectedHigh: 10,
      expectedWheel: false,
    },
    {
      label: '엣지케이스: 랩어라운드 비스트레이트 (Q-K-A-2-3, 혼합) -> 하이카드',
      cards: [card('Q', 'S'), card('K', 'H'), card('A', 'D'), card(2, 'C'), card(3, 'S')],
      expectedId: 'HIGH_CARD',
      expectedDmg: 2,
      expectedHigh: 14,
      expectedWheel: false,
    },
    {
      label: '엣지케이스: 랩어라운드 동일무늬 (Q-K-A-2-3, ♠) -> 플러시(스트레이트 아님)',
      cards: [card('Q', 'S'), card('K', 'S'), card('A', 'S'), card(2, 'S'), card(3, 'S')],
      expectedId: 'FLUSH',
      expectedDmg: 30,
      expectedHigh: 14,
      expectedWheel: false,
    },
    {
      label: '트리플 (8-8-8-3-K)',
      cards: [card(8, 'S'), card(8, 'H'), card(8, 'D'), card(3, 'C'), card('K', 'S')],
      expectedId: 'THREE_OF_A_KIND',
      expectedDmg: 15,
      expectedHigh: 8,
      expectedWheel: false,
    },
    {
      label: '투페어 (J-J-4-4-A)',
      cards: [card('J', 'S'), card('J', 'H'), card(4, 'D'), card(4, 'C'), card('A', 'S')],
      expectedId: 'TWO_PAIR',
      expectedDmg: 10,
      expectedHigh: 11,
      expectedWheel: false,
    },
    {
      label: '원페어 (A-A-7-9-2)',
      cards: [card('A', 'S'), card('A', 'H'), card(7, 'D'), card(9, 'C'), card(2, 'S')],
      expectedId: 'ONE_PAIR',
      expectedDmg: 5,
      expectedHigh: 14,
      expectedWheel: false,
    },
    {
      label: '하이카드 (2-5-8-J-K)',
      cards: [card(2, 'S'), card(5, 'H'), card(8, 'D'), card('J', 'C'), card('K', 'S')],
      expectedId: 'HIGH_CARD',
      expectedDmg: 2,
      expectedHigh: 13,
      expectedWheel: false,
    },
  ];

  for (const tc of pokerCases) {
    test(tc.label, () => {
      const res = Poker.evaluatePokerHand(tc.cards);
      assert.strictEqual(res.id, tc.expectedId, `Expected ${tc.expectedId}, got ${res.id}`);
      assert.strictEqual(res.baseDamage, tc.expectedDmg, `Expected ${tc.expectedDmg} DMG, got ${res.baseDamage}`);
      assert.strictEqual(res.highCard, tc.expectedHigh, `Expected highCard ${tc.expectedHigh}, got ${res.highCard}`);
      assert.strictEqual(res.isWheel, tc.expectedWheel, `Expected isWheel ${tc.expectedWheel}, got ${res.isWheel}`);
    });
  }

  test('잘못된 카드 장수(4장) 입력 시 예외 발생', () => {
    assert.throws(() => Poker.evaluatePokerHand([card(2, 'S'), card(3, 'S'), card(4, 'S'), card(5, 'S')]));
  });

  console.log('\n=== 2. Weapon Bonus Calculations ===');

  test('플러시 소드: 플러시 +50% (30 -> 45), 로열 플러시 (120 -> 180)', () => {
    const w = Data.getWeaponById('FLUSH_SWORD');
    assert.strictEqual(w.applyLineBonus(Poker.POKER_HANDS.FLUSH).damage, 45);
    assert.strictEqual(w.applyLineBonus(Poker.POKER_HANDS.ROYAL_FLUSH).damage, 180);
    assert.strictEqual(w.applyLineBonus(Poker.POKER_HANDS.ONE_PAIR).damage, 5);
  });

  test('페어 액스: 원페어(5->11), 투페어(10->16)', () => {
    const w = Data.getWeaponById('PAIR_AXE');
    assert.strictEqual(w.applyLineBonus(Poker.POKER_HANDS.ONE_PAIR).damage, 11);
    assert.strictEqual(w.applyLineBonus(Poker.POKER_HANDS.TWO_PAIR).damage, 16);
    assert.strictEqual(w.applyLineBonus(Poker.POKER_HANDS.FLUSH).damage, 30);
  });

  test('트윈 대거: 2줄 이상 콤보 시 +12 추가 데미지', () => {
    const w = Data.getWeaponById('TWIN_DAGGER');
    assert.strictEqual(w.applyComboBonus(1).bonus, 0);
    assert.strictEqual(w.applyComboBonus(2).bonus, 12);
    assert.strictEqual(w.applyComboBonus(3).bonus, 12);
  });

  test('던전 상점(무기·방패 구매/장착, 여관 휴식) 및 화염구 마법 검증', () => {
    const engine = new GameEngine({
      timing: {
        playerPreResolveMs: 0,
        lineHighlightMs: 0,
        comboPauseMs: 0,
        noLinePauseMs: 0,
        enemyThinkMs: 0,
        enemyBetweenCardsMs: 0,
        boardResetMs: 0,
        statusTickMs: 0,
      },
    });
    engine.startNewRun('PAIR_AXE');
    // Fireball deals 18 + burn 2 turns
    const hpBefore = engine.getSnapshot().monsterHp;
    assert.strictEqual(engine.useSkill('FIREBALL'), true);
    assert.strictEqual(engine.getSnapshot().monsterHp, hpBefore - 18);
    assert.strictEqual(engine.getSnapshot().monsterStatus.burn, 2);

    // Defeat 1F monster to enter STAGE_CLEAR shop
    engine.state.monsterHp = 10;
    engine.state.skillCooldowns.FIREBALL = 0;
    assert.strictEqual(engine.useSkill('FIREBALL'), true);
    assert.strictEqual(engine.getSnapshot().phase, Data.PHASES.STAGE_CLEAR);
    assert.ok(engine.getSnapshot().gold >= 35, 'Gold reward should be awarded');

    // Buy Iron Shield (55G) with enough gold
    engine.state.gold = 200;
    assert.strictEqual(engine.buyOrEquipShield('IRON_SHIELD'), true);
    assert.strictEqual(engine.getSnapshot().shieldId, 'IRON_SHIELD');
    assert.strictEqual(engine.getSnapshot().gold, 145);

    // Buy Max HP up (45G)
    assert.strictEqual(engine.buyMaxHpUp(), true);
    assert.strictEqual(engine.getSnapshot().playerMaxHp, 140);
    assert.strictEqual(engine.getSnapshot().gold, 100);

    // Advance to 2F
    engine.proceedToNextStage();
    assert.strictEqual(engine.getSnapshot().stageIndex, 1);
    assert.strictEqual(engine.getSnapshot().phase, Data.PHASES.PLAYER_TURN);
  });

  console.log('\n=== 3. Monster AI Tactical Search ===');

  test('AI가 5장 로열 플러시 완성 자리를 정확히 탐색하여 선택', () => {
    const board = Array.from({ length: 5 }, () => Array(5).fill(null));
    // Row 1 center 3 cards: J♠, Q♠, K♠
    board[1][1] = card('J', 'S');
    board[1][2] = card('Q', 'S');
    board[1][3] = card('K', 'S');
    // Other center cards (random non-royal)
    board[2][1] = card(2, 'D');
    board[2][2] = card(7, 'C');
    board[2][3] = card(4, 'H');
    board[3][1] = card(9, 'D');
    board[3][2] = card(3, 'H');
    board[3][3] = card(8, 'C');

    const enemyHand = [card(10, 'S'), card('A', 'S'), card(2, 'H'), card(6, 'D')];
    const move = AI.chooseEnemyMove(board, enemyHand, new Set(), 1.0);
    assert.ok(move, 'AI must return a move');
    assert.strictEqual(move.expectedDamage, 120, `Expected Royal Flush 120 DMG, got ${move.expectedDamage}`);
    assert.strictEqual(move.completedLines[0].evaluation.id, 'ROYAL_FLUSH');
  });

  console.log('\n=== 4. GameEngine FSM, Undo, Skills & Board Reset ===');

  await testAsync('초기 보드 3x3(9장) + 손패(4/4) + 덱(35) = 52장 중복 없음 & Undo 검증', async () => {
    const engine = new GameEngine({
      timing: {
        playerPreResolveMs: 0,
        lineHighlightMs: 0,
        comboPauseMs: 0,
        noLinePauseMs: 0,
        enemyThinkMs: 0,
        enemyBetweenCardsMs: 0,
        boardResetMs: 0,
      },
    });
    engine.startNewRun('PAIR_AXE');
    const snap = engine.getSnapshot();
    assert.strictEqual(snap.phase, Data.PHASES.PLAYER_TURN);
    assert.strictEqual(snap.playerHand.length, 4);
    assert.strictEqual(snap.enemyHandCount, 4);
    assert.strictEqual(snap.deckCount, 35);

    // Verify 9 center cards & 16 empty outer cells
    let filled = 0;
    const seen = new Set();
    for (let r = 0; r < 5; r++) {
      for (let c = 0; c < 5; c++) {
        const cell = snap.board[r][c];
        const inCenter = r >= 1 && r <= 3 && c >= 1 && c <= 3;
        assert.strictEqual(Boolean(cell), inCenter);
        if (cell) {
          filled++;
          seen.add(cell.id);
        }
      }
    }
    assert.strictEqual(filled, 9);
    snap.playerHand.forEach((c) => seen.add(c.id));
    engine.state.enemyHand.forEach((c) => seen.add(c.id));
    engine.state.deck.forEach((c) => seen.add(c.id));
    assert.strictEqual(seen.size, 52, 'All 52 cards must be unique');

    // Place 1 card, then undo
    assert.strictEqual(engine.selectHandCard(0), true);
    assert.strictEqual(engine.handleBoardCellTap(1, 0), true);
    assert.strictEqual(engine.getSnapshot().phase, Data.PHASES.PLAYER_TURN);
    assert.strictEqual(engine.getSnapshot().playerHand.length, 3);
    assert.strictEqual(engine.undoStagedCard(), true);
    assert.strictEqual(engine.getSnapshot().playerHand.length, 4);
    assert.strictEqual(engine.getSnapshot().board[1][0], null);

    // Redraw skill
    assert.strictEqual(engine.useSkill('REDRAW'), true);
    assert.strictEqual(engine.getSnapshot().playerHand.length, 4);
    assert.strictEqual(engine.getSnapshot().skillCooldowns.REDRAW, 2);
    assert.strictEqual(engine.useSkill('REDRAW'), false, 'Cooldown should prevent immediate reuse');

    // Play full turn (place 2 cards at (1,0) and (1,4) to complete Row 1)
    engine.selectHandCard(0);
    engine.handleBoardCellTap(1, 0);
    engine.selectHandCard(0);
    engine.handleBoardCellTap(1, 4);

    // Wait for async turn resolution + enemy turn
    await new Promise((r) => setTimeout(r, 30));
    const after = engine.getSnapshot();
    assert.ok(
      after.phase === Data.PHASES.PLAYER_TURN ||
        after.phase === Data.PHASES.STAGE_CLEAR ||
        after.phase === Data.PHASES.GAME_OVER,
      `Expected resolved phase, got ${after.phase}`
    );
    assert.ok(after.monsterHp < after.monster.maxHp, 'Monster should have taken damage from Row 1');
    if (after.phase === Data.PHASES.PLAYER_TURN) {
      assert.strictEqual(after.playerHand.length, 4, 'Player hand must refill to 4');
      assert.strictEqual(after.skillCooldowns.REDRAW, 1, 'Cooldown should tick down after turn');
    }
  });

  await testAsync('25칸 보드 완성 시 자동 보드 리셋(중앙 3x3 재배치, 중복 없음)', async () => {
    const engine = new GameEngine({
      timing: {
        playerPreResolveMs: 0,
        lineHighlightMs: 0,
        comboPauseMs: 0,
        noLinePauseMs: 0,
        enemyThinkMs: 0,
        enemyBetweenCardsMs: 0,
        boardResetMs: 0,
      },
    });
    engine.startNewRun('FLUSH_SWORD');
    engine.state.monsterHp = 9999;
    engine.state.playerHp = 9999;
    engine.state.playerMaxHp = 9999;

    // Fill 14 of the 16 outer cells leaving only (0,0) and (0,4) empty
    const outerCells = [];
    for (let r = 0; r < 5; r++) {
      for (let c = 0; c < 5; c++) {
        if (!engine.state.board[r][c] && !(r === 0 && (c === 0 || c === 4))) {
          outerCells.push({ r, c });
        }
      }
    }
    for (const pos of outerCells) {
      engine.state.board[pos.r][pos.c] = engine.drawCards(1)[0];
    }

    let boardResetFired = false;
    engine.on('boardReset', () => {
      boardResetFired = true;
    });

    engine.selectHandCard(0);
    engine.handleBoardCellTap(0, 0);
    engine.selectHandCard(0);
    engine.handleBoardCellTap(0, 4);

    await new Promise((r) => setTimeout(r, 30));
    assert.strictEqual(boardResetFired, true, 'boardReset event must fire when 25th card is placed');

    // Note: Enemy will then have placed 2 cards on the freshly reset 9-card board -> 11 cards total!
    let count = 0;
    const uniqueIds = new Set();
    for (let r = 0; r < 5; r++) {
      for (let c = 0; c < 5; c++) {
        if (engine.state.board[r][c]) {
          count++;
          uniqueIds.add(engine.state.board[r][c].id);
        }
      }
    }
    assert.strictEqual(count, 11, `Expected 9 reset + 2 enemy cards = 11, got ${count}`);
    engine.state.playerHand.forEach((c) => uniqueIds.add(c.id));
    engine.state.enemyHand.forEach((c) => uniqueIds.add(c.id));
    engine.state.deck.forEach((c) => uniqueIds.add(c.id));
    assert.strictEqual(uniqueIds.size, 52, 'After board reset, deck + board + hands must still have 52 unique cards');
  });

  console.log(`\nSummary: ${passed} passed, ${failed} failed.\n`);
  if (failed > 0) process.exit(1);
}

run();
