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

const ZERO_TIMING = {
  lineHighlightMs: 0,
  comboPauseMs: 0,
  noLinePauseMs: 0,
  enemyThinkMs: 0,
  enemyBetweenCardsMs: 0,
  enemyPreResolveMs: 0,
  boardResetMs: 0,
  statusTickMs: 0,
};

async function run() {
  console.log('\n=== 1. evaluatePokerHand — 10개 족보 & 엣지케이스 ===');

  const pokerCases = [
    { label: '로열 플러시 (10-J-Q-K-A, ♠)', cards: [card(10, 'S'), card('J', 'S'), card('Q', 'S'), card('K', 'S'), card('A', 'S')], id: 'ROYAL_FLUSH', dmg: 120, high: 14, wheel: false },
    { label: '로열 플러시 비정렬 (A-10-K-J-Q, ♥)', cards: [card('A', 'H'), card(10, 'H'), card('K', 'H'), card('J', 'H'), card('Q', 'H')], id: 'ROYAL_FLUSH', dmg: 120, high: 14, wheel: false },
    { label: '스트레이트 플러시 일반 (5-6-7-8-9, ♦)', cards: [card(5, 'D'), card(6, 'D'), card(7, 'D'), card(8, 'D'), card(9, 'D')], id: 'STRAIGHT_FLUSH', dmg: 90, high: 9, wheel: false },
    { label: '백스트레이트 플러시 (A-2-3-4-5, ♣)', cards: [card('A', 'C'), card(2, 'C'), card(3, 'C'), card(4, 'C'), card(5, 'C')], id: 'STRAIGHT_FLUSH', dmg: 90, high: 5, wheel: true },
    { label: '포카드 (9-9-9-9-K)', cards: [card(9, 'S'), card(9, 'H'), card(9, 'D'), card(9, 'C'), card('K', 'S')], id: 'FOUR_OF_A_KIND', dmg: 60, high: 9, wheel: false },
    { label: '풀하우스 (Q-Q-Q-7-7)', cards: [card('Q', 'S'), card('Q', 'H'), card('Q', 'D'), card(7, 'C'), card(7, 'S')], id: 'FULL_HOUSE', dmg: 40, high: 12, wheel: false },
    { label: '플러시 (2-5-9-J-K, ♥)', cards: [card(2, 'H'), card(5, 'H'), card(9, 'H'), card('J', 'H'), card('K', 'H')], id: 'FLUSH', dmg: 30, high: 13, wheel: false },
    { label: '로열 스트레이트 비동일무늬 (10-J-Q-K-A)', cards: [card(10, 'S'), card('J', 'H'), card('Q', 'D'), card('K', 'C'), card('A', 'S')], id: 'STRAIGHT', dmg: 25, high: 14, wheel: false },
    { label: '백스트레이트 (A-2-3-4-5)', cards: [card('A', 'S'), card(2, 'H'), card(3, 'D'), card(4, 'C'), card(5, 'S')], id: 'STRAIGHT', dmg: 25, high: 5, wheel: true },
    { label: '일반 스트레이트 (6-7-8-9-10)', cards: [card(6, 'S'), card(7, 'H'), card(8, 'D'), card(9, 'C'), card(10, 'S')], id: 'STRAIGHT', dmg: 25, high: 10, wheel: false },
    { label: '랩어라운드 비스트레이트 (Q-K-A-2-3) -> 하이카드', cards: [card('Q', 'S'), card('K', 'H'), card('A', 'D'), card(2, 'C'), card(3, 'S')], id: 'HIGH_CARD', dmg: 2, high: 14, wheel: false },
    { label: '랩어라운드 동일무늬 (Q-K-A-2-3, ♠) -> 플러시', cards: [card('Q', 'S'), card('K', 'S'), card('A', 'S'), card(2, 'S'), card(3, 'S')], id: 'FLUSH', dmg: 30, high: 14, wheel: false },
    { label: '트리플 (8-8-8-3-K)', cards: [card(8, 'S'), card(8, 'H'), card(8, 'D'), card(3, 'C'), card('K', 'S')], id: 'THREE_OF_A_KIND', dmg: 15, high: 8, wheel: false },
    { label: '투페어 (J-J-4-4-A)', cards: [card('J', 'S'), card('J', 'H'), card(4, 'D'), card(4, 'C'), card('A', 'S')], id: 'TWO_PAIR', dmg: 10, high: 11, wheel: false },
    { label: '원페어 (A-A-7-9-2)', cards: [card('A', 'S'), card('A', 'H'), card(7, 'D'), card(9, 'C'), card(2, 'S')], id: 'ONE_PAIR', dmg: 5, high: 14, wheel: false },
    { label: '하이카드 (2-5-8-J-K)', cards: [card(2, 'S'), card(5, 'H'), card(8, 'D'), card('J', 'C'), card('K', 'S')], id: 'HIGH_CARD', dmg: 2, high: 13, wheel: false },
  ];

  for (const tc of pokerCases) {
    test(tc.label, () => {
      const res = Poker.evaluatePokerHand(tc.cards);
      assert.strictEqual(res.id, tc.id);
      assert.strictEqual(res.baseDamage, tc.dmg);
      assert.strictEqual(res.highCard, tc.high);
      assert.strictEqual(res.isWheel, tc.wheel);
    });
  }

  test('잘못된 카드 장수(4장) 예외 발생', () => {
    assert.throws(() => Poker.evaluatePokerHand([card(2, 'S'), card(3, 'S'), card(4, 'S'), card(5, 'S')]));
  });

  console.log('\n=== 2. 멀티라인 콤보 & AI 2장 배치 탐색 ===');

  test('멀티라인 2줄 동시 완성(가로 + 대각선) 콤보 판정', () => {
    const board = Array.from({ length: 5 }, () => Array(5).fill(null));
    // Pre-fill row 0 cols 1..4 and diag D0 cells (1,1)..(4,4) leaving (0,0) empty
    board[0][1] = card(10, 'S');
    board[0][2] = card('J', 'S');
    board[0][3] = card('Q', 'S');
    board[0][4] = card('K', 'S');
    board[1][1] = card('A', 'H');
    board[2][2] = card('A', 'D');
    board[3][3] = card('A', 'C');
    board[4][4] = card(5, 'D');
    // Place A♠ at (0,0) -> completes BOTH Row 0 (Royal Flush!) AND Diag D0 (Four of a Kind!)
    board[0][0] = card('A', 'S');

    const lines = Poker.findNewlyCompletedLines(board, new Set());
    assert.strictEqual(lines.length, 2);
    const ids = lines.map((l) => l.evaluation.id).sort();
    assert.deepStrictEqual(ids, ['FOUR_OF_A_KIND', 'ROYAL_FLUSH']);
  });

  test('AI가 5장 로열 플러시 완성 자리를 정확히 탐색하여 선택', () => {
    const board = Array.from({ length: 5 }, () => Array(5).fill(null));
    board[1][1] = card('J', 'S');
    board[1][2] = card('Q', 'S');
    board[1][3] = card('K', 'S');
    board[2][1] = card(2, 'D');
    board[2][2] = card(7, 'C');
    board[2][3] = card(4, 'H');
    board[3][1] = card(9, 'D');
    board[3][2] = card(3, 'H');
    board[3][3] = card(8, 'C');

    const enemyHand = [card(10, 'S'), card('A', 'S'), card(2, 'H'), card(6, 'D')];
    const move = AI.chooseEnemyMove(board, enemyHand, new Set(), 1.0);
    assert.ok(move);
    assert.strictEqual(move.expectedDamage, 120);
    assert.strictEqual(move.completedLines[0].evaluation.id, 'ROYAL_FLUSH');
  });

  console.log('\n=== 3. 마을↔던전(B1F~) · 횟수 제한 마법 · 실시간 무기 스왑 ===');

  await testAsync('2장 배치 미리보기 중 무기 스왑 시 예상 피해 즉시 갱신 + 공격 확정', async () => {
    const engine = new GameEngine({ timing: ZERO_TIMING });
    engine.startNewRun();
    assert.strictEqual(engine.getSnapshot().phase, Data.PHASES.TOWN);
    assert.strictEqual(engine.enterDungeonFloor(0), true);
    assert.strictEqual(engine.getSnapshot().floor.code, 'B1F');

    // Deterministic Row 1 -> One Pair
    engine.state.board[1][1] = card('A', 'S');
    engine.state.board[1][2] = card(2, 'D');
    engine.state.board[1][3] = card(5, 'C');
    engine.state.playerHand = [card('A', 'H'), card(9, 'S'), card(3, 'D'), card(4, 'C')];

    engine.selectHandCard(0);
    engine.handleBoardCellTap(1, 0);
    engine.selectHandCard(0);
    engine.handleBoardCellTap(1, 4);

    assert.strictEqual(engine.getSnapshot().preview.finalDamage, 6, '브로드소드 원페어 = 6');
    assert.strictEqual(engine.switchActiveWeapon('HAND_AXE'), true);
    assert.strictEqual(engine.getSnapshot().preview.finalDamage, 10, '배틀 액스 원페어 = 10 즉시 갱신');

    assert.strictEqual(engine.confirmPlayerAttack(), true);
    await new Promise((r) => setTimeout(r, 30));
    assert.ok(engine.getSnapshot().monsterHp <= engine.getSnapshot().monster.maxHp - 10);
  });

  test('전투당 횟수 제한 마법(MP 없음) & 마을 상점·여관·층 해금 루프', () => {
    const engine = new GameEngine({ timing: ZERO_TIMING });
    engine.startNewRun();
    engine.state.gold = 300;
    // Buy & equip SWAP_BOARD and LIGHTNING spells
    assert.strictEqual(engine.buyOrEquipSpell('SWAP_BOARD'), true);
    assert.strictEqual(engine.buyOrEquipSpell('LIGHTNING'), true);
    assert.strictEqual(engine.buyOrEquipShield('IRON_SHIELD'), true);

    assert.strictEqual(engine.enterDungeonFloor(0), true);
    assert.strictEqual(engine.getSnapshot().spellUsesLeft.LIGHTNING, 1);

    // Cast LIGHTNING (uses 1 -> 0, cannot cast again in same battle)
    const hpBefore = engine.getSnapshot().monsterHp;
    assert.strictEqual(engine.castSpell('LIGHTNING'), true);
    assert.strictEqual(engine.getSnapshot().monsterHp, hpBefore - 28);
    assert.strictEqual(engine.getSnapshot().spellUsesLeft.LIGHTNING, 0);
    assert.strictEqual(engine.castSpell('LIGHTNING'), false);

    // Clear B1F encounters (0 -> 1 -> 2 boss) -> unlocks B2F!
    engine.state.encounterIndex = 2;
    engine.startCurrentEncounter();
    engine.state.monsterHp = 10;
    assert.strictEqual(engine.castSpell('LIGHTNING'), true);
    assert.strictEqual(engine.getSnapshot().phase, Data.PHASES.BATTLE_VICTORY);
    assert.strictEqual(engine.getSnapshot().maxUnlockedFloor, 1, 'B2F 해금됨');

    // Return to town & rest at Inn
    engine.state.playerHp = 50;
    assert.strictEqual(engine.returnToTown(), true);
    assert.strictEqual(engine.restAtInn(), true);
    assert.strictEqual(engine.getSnapshot().playerHp, engine.getSnapshot().playerMaxHp);
  });

  await testAsync('25칸 보드 완성 시 자동 보드 리셋(52장 무중복 유지)', async () => {
    const engine = new GameEngine({ timing: ZERO_TIMING });
    engine.startNewRun();
    engine.enterDungeonFloor(0);
    engine.state.monsterHp = 9999;
    engine.state.playerHp = 9999;
    engine.state.playerMaxHp = 9999;

    for (let r = 0; r < 5; r++) {
      for (let c = 0; c < 5; c++) {
        if (!engine.state.board[r][c] && !(r === 0 && (c === 0 || c === 4))) {
          engine.state.board[r][c] = engine.drawCards(1)[0];
        }
      }
    }

    let resetFired = false;
    engine.on('boardReset', () => { resetFired = true; });

    engine.selectHandCard(0);
    engine.handleBoardCellTap(0, 0);
    engine.selectHandCard(0);
    engine.handleBoardCellTap(0, 4);
    engine.confirmPlayerAttack();

    await new Promise((r) => setTimeout(r, 30));
    assert.strictEqual(resetFired, true);

    const uniqueIds = new Set();
    for (let r = 0; r < 5; r++) {
      for (let c = 0; c < 5; c++) {
        if (engine.state.board[r][c]) uniqueIds.add(engine.state.board[r][c].id);
      }
    }
    engine.state.playerHand.forEach((c) => uniqueIds.add(c.id));
    engine.state.enemyHand.forEach((c) => uniqueIds.add(c.id));
    engine.state.deck.forEach((c) => uniqueIds.add(c.id));
    assert.strictEqual(uniqueIds.size, 52);
  });

  console.log(`\nSummary: ${passed} passed, ${failed} failed.\n`);
  if (failed > 0) process.exit(1);
}

run();
