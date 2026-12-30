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
  console.log('\n=== 1. evaluatePokerHand — 10 Canonical Hands & Edge Cases ===');

  const pokerCases = [
    { label: '로열 플러시 (10-J-Q-K-A, ♠)', cards: [card(10, 'S'), card('J', 'S'), card('Q', 'S'), card('K', 'S'), card('A', 'S')], id: 'ROYAL_FLUSH', dmg: 120, high: 14, wheel: false },
    { label: '로열 플러시 비정렬 (A-10-K-J-Q, ♥)', cards: [card('A', 'H'), card(10, 'H'), card('K', 'H'), card('J', 'H'), card('Q', 'H')], id: 'ROYAL_FLUSH', dmg: 120, high: 14, wheel: false },
    { label: '스트레이트 플러시 일반 (5-6-7-8-9, ♦)', cards: [card(5, 'D'), card(6, 'D'), card(7, 'D'), card(8, 'D'), card(9, 'D')], id: 'STRAIGHT_FLUSH', dmg: 90, high: 9, wheel: false },
    { label: '스트레이트 플러시 백스트레이트 (A-2-3-4-5, ♣)', cards: [card('A', 'C'), card(2, 'C'), card(3, 'C'), card(4, 'C'), card(5, 'C')], id: 'STRAIGHT_FLUSH', dmg: 90, high: 5, wheel: true },
    { label: '포카드 (9-9-9-9-K)', cards: [card(9, 'S'), card(9, 'H'), card(9, 'D'), card(9, 'C'), card('K', 'S')], id: 'FOUR_OF_A_KIND', dmg: 60, high: 9, wheel: false },
    { label: '풀하우스 (Q-Q-Q-7-7)', cards: [card('Q', 'S'), card('Q', 'H'), card('Q', 'D'), card(7, 'C'), card(7, 'S')], id: 'FULL_HOUSE', dmg: 40, high: 12, wheel: false },
    { label: '플러시 (2-5-9-J-K, ♥)', cards: [card(2, 'H'), card(5, 'H'), card(9, 'H'), card('J', 'H'), card('K', 'H')], id: 'FLUSH', dmg: 30, high: 13, wheel: false },
    { label: '스트레이트 브로드웨이 (10-J-Q-K-A)', cards: [card(10, 'S'), card('J', 'H'), card('Q', 'D'), card('K', 'C'), card('A', 'S')], id: 'STRAIGHT', dmg: 25, high: 14, wheel: false },
    { label: '스트레이트 백스트레이트 (A-2-3-4-5)', cards: [card('A', 'S'), card(2, 'H'), card(3, 'D'), card(4, 'C'), card(5, 'S')], id: 'STRAIGHT', dmg: 25, high: 5, wheel: true },
    { label: '스트레이트 일반 (6-7-8-9-10)', cards: [card(6, 'S'), card(7, 'H'), card(8, 'D'), card(9, 'C'), card(10, 'S')], id: 'STRAIGHT', dmg: 25, high: 10, wheel: false },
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

  console.log('\n=== 2. Weapon Damage Tables & AI Tactical Search ===');

  test('무기별 고유 10족보 피해표 비교 (철검 vs 전투 도끼 vs 레이피어)', () => {
    const sword = Data.getWeaponById('IRON_SWORD');
    const axe = Data.getWeaponById('BATTLE_AXE');
    const rapier = Data.getWeaponById('FLUSH_RAPIER');
    assert.strictEqual(Data.getWeaponLineDamage(sword, Poker.POKER_HANDS.ONE_PAIR), 6);
    assert.strictEqual(Data.getWeaponLineDamage(axe, Poker.POKER_HANDS.ONE_PAIR), 10);
    assert.strictEqual(Data.getWeaponLineDamage(rapier, Poker.POKER_HANDS.FLUSH), 52);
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

  console.log('\n=== 3. Classic Mechanics: 2-Card Preview, Live Weapon Swap, Board-Swap Magic & Dungeon Map ===');

  await testAsync('2장 배치 실시간 미리보기 + 전투 중 무기 스왑 + 공격 확정 + MP/코인 획득', async () => {
    const engine = new GameEngine({ timing: ZERO_TIMING });
    engine.startNewRun();
    assert.strictEqual(engine.getSnapshot().phase, Data.PHASES.DUNGEON_MAP);

    // Enter 1-1 Slime battle
    assert.strictEqual(engine.enterDungeonNode('1-1'), true);
    assert.strictEqual(engine.getSnapshot().phase, Data.PHASES.PLAYER_TURN);

    // Force deterministic Row 1 -> One Pair (A-A-2-5-9)
    engine.state.board[1][1] = card('A', 'S');
    engine.state.board[1][2] = card(2, 'D');
    engine.state.board[1][3] = card(5, 'C');
    engine.state.playerHand = [card('A', 'H'), card(9, 'S'), card(3, 'D'), card(4, 'C')];

    // Stage 2 cards -> MUST stay in PLAYER_TURN with live preview!
    engine.selectHandCard(0);
    engine.handleBoardCellTap(1, 0);
    engine.selectHandCard(0);
    engine.handleBoardCellTap(1, 4);

    let snap = engine.getSnapshot();
    assert.strictEqual(snap.phase, Data.PHASES.PLAYER_TURN, 'Should stay in PLAYER_TURN for attack confirm');
    assert.ok(snap.preview, 'Preview must be populated');
    assert.strictEqual(snap.preview.lines[0].evaluation.id, 'ONE_PAIR');
    assert.strictEqual(snap.preview.finalDamage, 6, 'Iron Sword One Pair = 6 DMG');

    // Switch weapon mid-preview to Battle Axe -> preview updates live to 10 DMG!
    assert.strictEqual(engine.switchActiveWeapon('BATTLE_AXE'), true);
    snap = engine.getSnapshot();
    assert.strictEqual(snap.preview.finalDamage, 10, 'Battle Axe One Pair = 10 DMG');

    const mpBefore = snap.playerMp;
    const goldBefore = snap.gold;

    // Confirm attack!
    assert.strictEqual(engine.confirmPlayerAttack(), true);
    await new Promise((r) => setTimeout(r, 30));

    const after = engine.getSnapshot();
    assert.ok(after.monsterHp <= after.monster.maxHp - 10, 'Monster took 10 DMG from Battle Axe');
    assert.ok(after.playerMp > mpBefore, 'MP should charge on poker hand completion');
    assert.ok(after.gold > goldBefore, 'Coins should drop on poker hand completion');
  });

  test('보드 교체 마법(SWAP_BOARD): 보드 위 2장 위치 맞바꾸기 + MP 차감', () => {
    const engine = new GameEngine({ timing: ZERO_TIMING });
    engine.startNewRun();
    engine.enterDungeonNode('1-1');
    engine.state.playerMp = 40;

    const c1Before = engine.state.board[1][1];
    const c2Before = engine.state.board[2][2];

    assert.strictEqual(engine.castMagic('SWAP_BOARD'), true);
    assert.strictEqual(engine.getSnapshot().phase, Data.PHASES.SWAP_SELECT);
    assert.strictEqual(engine.handleBoardCellTap(1, 1), true);
    assert.strictEqual(engine.handleBoardCellTap(2, 2), true);

    assert.strictEqual(engine.getSnapshot().phase, Data.PHASES.PLAYER_TURN);
    assert.strictEqual(engine.state.board[1][1].id, c2Before.id);
    assert.strictEqual(engine.state.board[2][2].id, c1Before.id);
    assert.strictEqual(engine.getSnapshot().playerMp, 15);
  });

  test('던전 맵 분기 탐색(전투 -> 보물상자 -> 대장간 상점 무기 3슬롯 장착 -> 보스 -> 2층)', () => {
    const engine = new GameEngine({ timing: ZERO_TIMING });
    engine.startNewRun();
    engine.enterDungeonNode('1-1');
    // Win 1-1 via Lightning
    engine.state.monsterHp = 10;
    engine.state.playerMp = 50;
    assert.strictEqual(engine.castMagic('LIGHTNING'), true);
    assert.strictEqual(engine.getSnapshot().phase, Data.PHASES.BATTLE_VICTORY);
    assert.strictEqual(engine.proceedAfterBattleVictory(), true);
    assert.strictEqual(engine.getSnapshot().phase, Data.PHASES.DUNGEON_MAP);

    // Choose Chest branch 1-2b
    assert.strictEqual(engine.enterDungeonNode('1-2b'), true);
    assert.strictEqual(engine.getSnapshot().phase, Data.PHASES.EVENT);
    assert.strictEqual(engine.closeEventOrShop(), true);

    // Enter Forge Shop 1-3, buy 3rd weapon (FLUSH_RAPIER)
    engine.state.gold = 200;
    assert.strictEqual(engine.enterDungeonNode('1-3'), true);
    assert.strictEqual(engine.getSnapshot().phase, Data.PHASES.SHOP);
    assert.strictEqual(engine.buyOrToggleWeapon('FLUSH_RAPIER'), true);
    assert.strictEqual(engine.getSnapshot().equippedWeapons.length, 3, 'Should carry 3 weapons');
    assert.strictEqual(engine.closeEventOrShop(), true);

    // Fight 1F Boss 1-4 and advance to 2F
    assert.strictEqual(engine.enterDungeonNode('1-4'), true);
    engine.state.monsterHp = 10;
    engine.state.playerMp = 50;
    engine.castMagic('LIGHTNING');
    assert.strictEqual(engine.proceedAfterBattleVictory(), true);
    assert.strictEqual(engine.getSnapshot().floorIndex, 1, 'Should advance to Floor 2');
  });

  await testAsync('25칸 보드 완성 시 자동 보드 리셋(52장 무중복 유지)', async () => {
    const engine = new GameEngine({ timing: ZERO_TIMING });
    engine.startNewRun();
    engine.enterDungeonNode('1-1');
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
