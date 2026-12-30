/**
 * Sword & Poker — Pure Poker Engine & Board Line Utilities
 * Works in both browser (window.SNP.Poker) and Node.js (module.exports).
 */
(function (root) {
  'use strict';

  const SUITS = ['S', 'H', 'D', 'C'];

  const SUIT_META = {
    S: { symbol: '♠', name: 'Spades', color: 'black' },
    H: { symbol: '♥', name: 'Hearts', color: 'red' },
    D: { symbol: '♦', name: 'Diamonds', color: 'red' },
    C: { symbol: '♣', name: 'Clubs', color: 'black' },
  };

  const RANK_STR_MAP = {
    '2': 2, '3': 3, '4': 4, '5': 5, '6': 6, '7': 7, '8': 8, '9': 9,
    '10': 10, 'T': 10, 'J': 11, 'Q': 12, 'K': 13, 'A': 14,
  };

  const RANK_LABELS = {
    2: '2', 3: '3', 4: '4', 5: '5', 6: '6', 7: '7', 8: '8', 9: '9',
    10: '10', 11: 'J', 12: 'Q', 13: 'K', 14: 'A',
  };

  /**
   * Canonical Poker Hand Table (Sword & Poker Damage Scale)
   */
  const POKER_HANDS = {
    HIGH_CARD:       { id: 'HIGH_CARD',       rankLevel: 0, nameEn: 'HIGH CARD',       nameKo: '하이카드',         baseDamage: 2 },
    ONE_PAIR:        { id: 'ONE_PAIR',        rankLevel: 1, nameEn: 'ONE PAIR',        nameKo: '원페어',           baseDamage: 5 },
    TWO_PAIR:        { id: 'TWO_PAIR',        rankLevel: 2, nameEn: 'TWO PAIR',        nameKo: '투페어',           baseDamage: 10 },
    THREE_OF_A_KIND: { id: 'THREE_OF_A_KIND', rankLevel: 3, nameEn: 'THREE OF A KIND', nameKo: '트리플',           baseDamage: 15 },
    STRAIGHT:        { id: 'STRAIGHT',        rankLevel: 4, nameEn: 'STRAIGHT',        nameKo: '스트레이트',       baseDamage: 25 },
    FLUSH:           { id: 'FLUSH',           rankLevel: 5, nameEn: 'FLUSH',           nameKo: '플러시',           baseDamage: 30 },
    FULL_HOUSE:      { id: 'FULL_HOUSE',      rankLevel: 6, nameEn: 'FULL HOUSE',      nameKo: '풀하우스',         baseDamage: 40 },
    FOUR_OF_A_KIND:  { id: 'FOUR_OF_A_KIND',  rankLevel: 7, nameEn: 'FOUR OF A KIND',  nameKo: '포카드',           baseDamage: 60 },
    STRAIGHT_FLUSH:  { id: 'STRAIGHT_FLUSH',  rankLevel: 8, nameEn: 'STRAIGHT FLUSH',  nameKo: '스트레이트 플러시', baseDamage: 90 },
    ROYAL_FLUSH:     { id: 'ROYAL_FLUSH',     rankLevel: 9, nameEn: 'ROYAL FLUSH',     nameKo: '로열 플러시',      baseDamage: 120 },
  };

  const POKER_HAND_LIST = Object.values(POKER_HANDS).sort((a, b) => b.rankLevel - a.rankLevel);

  /**
   * All 12 valid 5-card lines on a 5x5 grid:
   * 5 rows (R0..R4), 5 cols (C0..C4), 2 diagonals (D0, D1)
   */
  const BOARD_LINES = (function buildLines() {
    const lines = [];
    for (let r = 0; r < 5; r++) {
      lines.push({
        id: 'R' + r,
        type: 'row',
        cells: [0, 1, 2, 3, 4].map((c) => ({ r, c })),
      });
    }
    for (let c = 0; c < 5; c++) {
      lines.push({
        id: 'C' + c,
        type: 'col',
        cells: [0, 1, 2, 3, 4].map((r) => ({ r, c })),
      });
    }
    lines.push({
      id: 'D0',
      type: 'diag',
      cells: [0, 1, 2, 3, 4].map((i) => ({ r: i, c: i })),
    });
    lines.push({
      id: 'D1',
      type: 'diag',
      cells: [0, 1, 2, 3, 4].map((i) => ({ r: i, c: 4 - i })),
    });
    return lines;
  })();

  function normalizeRank(rawRank) {
    if (typeof rawRank === 'number') {
      if (rawRank === 1) return 14;
      if (rawRank >= 2 && rawRank <= 14) return rawRank;
    }
    if (typeof rawRank === 'string') {
      const key = rawRank.trim().toUpperCase();
      if (RANK_STR_MAP[key] !== undefined) return RANK_STR_MAP[key];
    }
    throw new Error('Invalid card rank: ' + String(rawRank));
  }

  function normalizeSuit(rawSuit) {
    if (typeof rawSuit !== 'string') {
      throw new Error('Invalid card suit: ' + String(rawSuit));
    }
    const s = rawSuit.trim().toUpperCase();
    if (s === '♠') return 'S';
    if (s === '♥') return 'H';
    if (s === '♦') return 'D';
    if (s === '♣') return 'C';
    if (SUIT_META[s]) return s;
    throw new Error('Invalid card suit: ' + String(rawSuit));
  }

  function formatRank(rank) {
    return RANK_LABELS[rank] || String(rank);
  }

  function cardKey(card) {
    return normalizeRank(card.rank) + '-' + normalizeSuit(card.suit);
  }

  /**
   * Pure 5-card poker hand evaluator.
   * Handles all edge cases including:
   * - A-2-3-4-5 Wheel / Back Straight (and Steel Wheel Straight Flush)
   * - 10-J-Q-K-A Broadway Straight and Royal Flush
   * - Non-wrapping protection (e.g. Q-K-A-2-3 is NOT a straight)
   *
   * @param {Array<{rank: number|string, suit: string}>} cards - Exactly 5 cards
   * @returns {{
   *   id: string,
   *   rankLevel: number,
   *   nameEn: string,
   *   nameKo: string,
   *   baseDamage: number,
   *   highCard: number,
   *   isWheel: boolean
   * }}
   */
  function evaluatePokerHand(cards) {
    if (!Array.isArray(cards) || cards.length !== 5) {
      throw new Error('evaluatePokerHand requires an array of exactly 5 cards.');
    }

    const normalized = cards.map((card) => ({
      rank: normalizeRank(card.rank),
      suit: normalizeSuit(card.suit),
    }));

    const ranks = normalized.map((c) => c.rank).sort((a, b) => a - b);
    const suits = normalized.map((c) => c.suit);

    // Frequency map of ranks
    const freqMap = Object.create(null);
    for (let i = 0; i < 5; i++) {
      const r = ranks[i];
      freqMap[r] = (freqMap[r] || 0) + 1;
    }

    const freqEntries = Object.keys(freqMap)
      .map((r) => ({ rank: Number(r), count: freqMap[r] }))
      .sort((a, b) => (b.count - a.count) || (b.rank - a.rank));

    const counts = freqEntries.map((e) => e.count);
    const isFlush = suits.every((s) => s === suits[0]);

    // Straight check requires 5 distinct ranks
    let isStraight = false;
    let isWheel = false;
    let straightHigh = ranks[4];

    if (freqEntries.length === 5) {
      const isRegularStraight = (ranks[4] - ranks[0] === 4);
      const isWheelStraight =
        ranks[0] === 2 &&
        ranks[1] === 3 &&
        ranks[2] === 4 &&
        ranks[3] === 5 &&
        ranks[4] === 14;

      if (isRegularStraight) {
        isStraight = true;
        straightHigh = ranks[4];
      } else if (isWheelStraight) {
        isStraight = true;
        isWheel = true;
        straightHigh = 5;
      }
    }

    const isRoyal = isFlush && isStraight && !isWheel && ranks[0] === 10 && ranks[4] === 14;

    let handMeta;
    let highCard = freqEntries[0].rank;

    if (isRoyal) {
      handMeta = POKER_HANDS.ROYAL_FLUSH;
      highCard = 14;
    } else if (isFlush && isStraight) {
      handMeta = POKER_HANDS.STRAIGHT_FLUSH;
      highCard = straightHigh;
    } else if (counts[0] === 4) {
      handMeta = POKER_HANDS.FOUR_OF_A_KIND;
    } else if (counts[0] === 3 && counts[1] === 2) {
      handMeta = POKER_HANDS.FULL_HOUSE;
    } else if (isFlush) {
      handMeta = POKER_HANDS.FLUSH;
      highCard = ranks[4];
    } else if (isStraight) {
      handMeta = POKER_HANDS.STRAIGHT;
      highCard = straightHigh;
    } else if (counts[0] === 3) {
      handMeta = POKER_HANDS.THREE_OF_A_KIND;
    } else if (counts[0] === 2 && counts[1] === 2) {
      handMeta = POKER_HANDS.TWO_PAIR;
    } else if (counts[0] === 2) {
      handMeta = POKER_HANDS.ONE_PAIR;
    } else {
      handMeta = POKER_HANDS.HIGH_CARD;
      highCard = ranks[4];
    }

    return {
      id: handMeta.id,
      rankLevel: handMeta.rankLevel,
      nameEn: handMeta.nameEn,
      nameKo: handMeta.nameKo,
      baseDamage: handMeta.baseDamage,
      highCard,
      isWheel,
    };
  }

  /**
   * Create a fresh standard 52-card deck.
   * Optionally exclude cards already held in hands (by rank-suit key).
   */
  function createDeck(excludeCards) {
    const excluded = new Set();
    if (Array.isArray(excludeCards)) {
      for (let i = 0; i < excludeCards.length; i++) {
        excluded.add(cardKey(excludeCards[i]));
      }
    }
    const deck = [];
    for (let s = 0; s < SUITS.length; s++) {
      for (let r = 2; r <= 14; r++) {
        const card = {
          id: r + SUITS[s],
          rank: r,
          suit: SUITS[s],
        };
        if (!excluded.has(r + '-' + SUITS[s])) {
          deck.push(card);
        }
      }
    }
    return deck;
  }

  function shuffleDeck(deck, rng) {
    const rand = typeof rng === 'function' ? rng : Math.random;
    const arr = deck.slice();
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      const tmp = arr[i];
      arr[i] = arr[j];
      arr[j] = tmp;
    }
    return arr;
  }

  /**
   * Find all 5-card lines that are completely filled and NOT yet in scoredLines.
   * Returns an array of { line, cards, evaluation }.
   */
  function findNewlyCompletedLines(board, scoredLines) {
    const results = [];
    for (let i = 0; i < BOARD_LINES.length; i++) {
      const line = BOARD_LINES[i];
      if (scoredLines && scoredLines.has(line.id)) continue;

      const cards = [];
      let full = true;
      for (let k = 0; k < 5; k++) {
        const { r, c } = line.cells[k];
        const cellCard = board[r][c];
        if (!cellCard) {
          full = false;
          break;
        }
        cards.push(cellCard);
      }

      if (full) {
        results.push({
          line,
          cards,
          evaluation: evaluatePokerHand(cards),
        });
      }
    }
    return results;
  }

  /**
   * Check which empty cells currently belong to a 4/5 line (match point indicator).
   */
  function getMatchPointCells(board, scoredLines) {
    const points = new Set();
    for (let i = 0; i < BOARD_LINES.length; i++) {
      const line = BOARD_LINES[i];
      if (scoredLines && scoredLines.has(line.id)) continue;
      let emptyCell = null;
      let filled = 0;
      for (let k = 0; k < 5; k++) {
        const { r, c } = line.cells[k];
        if (board[r][c]) {
          filled++;
        } else {
          emptyCell = r + ',' + c;
        }
      }
      if (filled === 4 && emptyCell) {
        points.add(emptyCell);
      }
    }
    return points;
  }

  const PokerAPI = {
    SUITS,
    SUIT_META,
    POKER_HANDS,
    POKER_HAND_LIST,
    BOARD_LINES,
    normalizeRank,
    normalizeSuit,
    formatRank,
    cardKey,
    evaluatePokerHand,
    createDeck,
    shuffleDeck,
    findNewlyCompletedLines,
    getMatchPointCells,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = PokerAPI;
  } else {
    root.SNP = root.SNP || {};
    root.SNP.Poker = PokerAPI;
  }
})(typeof window !== 'undefined' ? window : globalThis);
