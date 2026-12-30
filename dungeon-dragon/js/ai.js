/**
 * Sword & Poker — Monster Tactical AI
 * Searches all valid 2-card placements into empty board cells, prioritizing:
 * 1. Highest total completed poker-hand damage (including multi-line combos)
 * 2. Highest peak hand rank on ties
 * 3. Defensive board-safety heuristic when no 5-card line can be completed
 */
(function (root) {
  'use strict';

  const Poker =
    typeof module !== 'undefined' && module.exports
      ? require('./poker.js')
      : root.SNP.Poker;

  function cloneBoard(board) {
    return board.map((row) => row.slice());
  }

  function getEmptyCells(board) {
    const empties = [];
    for (let r = 0; r < 5; r++) {
      for (let c = 0; c < 5; c++) {
        if (!board[r][c]) {
          empties.push({ r, c });
        }
      }
    }
    return empties;
  }

  /**
   * Compute defensive score if the monster cannot complete any 5-card line:
   * Penalize leaving a 4-card open line with strong pair/flush potential for the player.
   */
  function evaluateBoardSafety(board, scoredLines) {
    let penalty = 0;
    const lines = Poker.BOARD_LINES;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (scoredLines && scoredLines.has(line.id)) continue;

      const cards = [];
      for (let k = 0; k < 5; k++) {
        const cell = board[line.cells[k].r][line.cells[k].c];
        if (cell) cards.push(cell);
      }

      if (cards.length === 4) {
        // Leaving 4 cards gives the player a 1-card completion opportunity
        penalty += 4;
        const suitCounts = Object.create(null);
        const rankCounts = Object.create(null);
        for (let c = 0; c < 4; c++) {
          suitCounts[cards[c].suit] = (suitCounts[cards[c].suit] || 0) + 1;
          rankCounts[cards[c].rank] = (rankCounts[cards[c].rank] || 0) + 1;
        }
        const maxSuit = Math.max(...Object.values(suitCounts));
        const maxRank = Math.max(...Object.values(rankCounts));
        if (maxSuit === 4) penalty += 14; // Danger: 4-flush setup for player
        if (maxRank >= 3) penalty += 16;  // Danger: Trips/Quads setup
        else if (maxRank === 2) penalty += 5;
      }
    }

    return -penalty;
  }

  /**
   * Choose the optimal 2-card move for the monster.
   *
   * @param {Array<Array<object|null>>} board - 5x5 board matrix
   * @param {Array<object>} enemyHand - Monster's current hand (2..4 cards)
   * @param {Set<string>} scoredLines - Line IDs already completed on this board
   * @param {number} atkMultiplier - Monster attack multiplier
   * @returns {{
   *   placements: Array<{ handIndex: number, card: object, r: number, c: number }>,
   *   expectedDamage: number,
   *   completedLines: Array<object>
   * } | null}
   */
  function chooseEnemyMove(board, enemyHand, scoredLines, atkMultiplier) {
    const empties = getEmptyCells(board);
    if (empties.length < 2 || !enemyHand || enemyHand.length < 2) {
      return null;
    }

    const mult = typeof atkMultiplier === 'number' ? atkMultiplier : 1;
    const tempBoard = cloneBoard(board);
    let bestMove = null;
    let bestScore = -Infinity;

    // Iterate unordered pairs of empty cells (e1 < e2)
    // and ordered pairs of distinct cards from hand (h1 !== h2)
    for (let e1 = 0; e1 < empties.length; e1++) {
      const cell1 = empties[e1];
      for (let e2 = e1 + 1; e2 < empties.length; e2++) {
        const cell2 = empties[e2];

        for (let h1 = 0; h1 < enemyHand.length; h1++) {
          const card1 = enemyHand[h1];
          tempBoard[cell1.r][cell1.c] = card1;

          for (let h2 = 0; h2 < enemyHand.length; h2++) {
            if (h1 === h2) continue;
            const card2 = enemyHand[h2];
            tempBoard[cell2.r][cell2.c] = card2;

            const completed = Poker.findNewlyCompletedLines(tempBoard, scoredLines);

            let rawDamage = 0;
            let maxRankLevel = -1;
            for (let m = 0; m < completed.length; m++) {
              rawDamage += completed[m].evaluation.baseDamage;
              if (completed[m].evaluation.rankLevel > maxRankLevel) {
                maxRankLevel = completed[m].evaluation.rankLevel;
              }
            }

            const scaledDamage = rawDamage > 0 ? Math.max(1, Math.round(rawDamage * mult)) : 0;

            // Composite score:
            // Immediate poker damage dominates overwhelmingly.
            // Secondary: peak hand rank + multi-line combo bonus + board safety.
            // Minor jitter breaks exact ties gracefully.
            let score;
            if (completed.length > 0) {
              score =
                scaledDamage * 10000 +
                rawDamage * 100 +
                maxRankLevel * 25 +
                completed.length * 10 +
                evaluateBoardSafety(tempBoard, scoredLines) * 0.5;
            } else {
              // Cannot complete a line: minimize player setups & save higher ranks in hand
              const spentRankPenalty = (card1.rank + card2.rank) * 0.15;
              score = evaluateBoardSafety(tempBoard, scoredLines) * 10 - spentRankPenalty;
            }

            if (score > bestScore) {
              bestScore = score;
              bestMove = {
                placements: [
                  { handIndex: h1, card: card1, r: cell1.r, c: cell1.c },
                  { handIndex: h2, card: card2, r: cell2.r, c: cell2.c },
                ],
                expectedDamage: scaledDamage,
                completedLines: completed,
              };
            }
          }

          tempBoard[cell2.r][cell2.c] = null;
        }

        tempBoard[cell1.r][cell1.c] = null;
      }
    }

    return bestMove;
  }

  const AIAPI = {
    chooseEnemyMove,
    getEmptyCells,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = AIAPI;
  } else {
    root.SNP = root.SNP || {};
    root.SNP.AI = AIAPI;
  }
})(typeof window !== 'undefined' ? window : globalThis);
