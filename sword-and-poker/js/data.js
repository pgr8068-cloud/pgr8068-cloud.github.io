/**
 * Sword & Poker — Static Game Data (Monsters, Weapons, Skills, FSM Phases)
 */
(function (root) {
  'use strict';

  const PHASES = Object.freeze({
    TITLE: 'TITLE',
    PLAYER_TURN: 'PLAYER_TURN',
    RESOLVING_PLAYER: 'RESOLVING_PLAYER',
    ENEMY_TURN: 'ENEMY_TURN',
    RESOLVING_ENEMY: 'RESOLVING_ENEMY',
    STAGE_CLEAR: 'STAGE_CLEAR',
    VICTORY: 'VICTORY',
    GAME_OVER: 'GAME_OVER',
  });

  const PLAYER_MAX_HP = 120;
  const STAGE_CLEAR_HEAL = 35;

  const SKILLS = Object.freeze({
    REDRAW: {
      id: 'REDRAW',
      nameKo: '다시 뽑기',
      nameEn: 'Redraw',
      cooldown: 2,
      icon: '🔄',
      desc: '손패 4장을 모두 새 카드로 교체합니다.',
    },
    HEAL: {
      id: 'HEAL',
      nameKo: '회복',
      nameEn: 'Heal',
      cooldown: 3,
      healAmount: 20,
      icon: '💚',
      desc: '플레이어 HP를 20 회복합니다.',
    },
  });

  const WEAPONS = [
    {
      id: 'FLUSH_SWORD',
      nameKo: '플러시 소드',
      nameEn: 'Flush Sword',
      icon: '⚔️',
      accent: '#38BDF8',
      shortTag: '플러시 +50%',
      desc: '플러시(스트레이트/로열 플러시 포함) 완성 시 데미지 +50%',
      applyLineBonus(evaluation) {
        if (
          evaluation.id === 'FLUSH' ||
          evaluation.id === 'STRAIGHT_FLUSH' ||
          evaluation.id === 'ROYAL_FLUSH'
        ) {
          const bonus = Math.round(evaluation.baseDamage * 0.5);
          return {
            damage: evaluation.baseDamage + bonus,
            bonus,
            label: '플러시 소드 +' + bonus,
          };
        }
        return { damage: evaluation.baseDamage, bonus: 0, label: null };
      },
      applyComboBonus() {
        return { bonus: 0, label: null };
      },
    },
    {
      id: 'PAIR_AXE',
      nameKo: '페어 액스',
      nameEn: 'Pair Axe',
      icon: '🪓',
      accent: '#F59E0B',
      shortTag: '페어 +5',
      desc: '원페어 · 투페어 완성 시 기본 데미지 +5 (안정적 화력)',
      applyLineBonus(evaluation) {
        if (evaluation.id === 'ONE_PAIR' || evaluation.id === 'TWO_PAIR') {
          return {
            damage: evaluation.baseDamage + 5,
            bonus: 5,
            label: '페어 액스 +5',
          };
        }
        return { damage: evaluation.baseDamage, bonus: 0, label: null };
      },
      applyComboBonus() {
        return { bonus: 0, label: null };
      },
    },
    {
      id: 'TWIN_DAGGER',
      nameKo: '트윈 대거',
      nameEn: 'Twin Dagger',
      icon: '🗡️',
      accent: '#A855F7',
      shortTag: '콤보 +10',
      desc: '한 턴에 2줄 이상 동시 완성(Combo) 시 추가 데미지 +10',
      applyLineBonus(evaluation) {
        return { damage: evaluation.baseDamage, bonus: 0, label: null };
      },
      applyComboBonus(lineCount) {
        if (lineCount >= 2) {
          return { bonus: 10, label: '트윈 대거 콤보 +10' };
        }
        return { bonus: 0, label: null };
      },
    },
  ];

  const MONSTERS = [
    {
      id: 'SLIME',
      stage: 1,
      nameKo: '에메랄드 슬라임',
      nameEn: 'Emerald Slime',
      title: '던전 입구의 점액체',
      maxHp: 85,
      atkMultiplier: 0.7,
      accent: '#10B981',
      svg: `<svg viewBox="0 0 64 64" aria-hidden="true">
        <defs>
          <radialGradient id="slimeGrad" cx="40%" cy="30%" r="65%">
            <stop offset="0%" stop-color="#6EE7B7"/>
            <stop offset="55%" stop-color="#10B981"/>
            <stop offset="100%" stop-color="#047857"/>
          </radialGradient>
        </defs>
        <ellipse cx="32" cy="55" rx="22" ry="5" fill="rgba(0,0,0,0.35)"/>
        <path d="M10 46 C10 24 20 12 32 12 C44 12 54 24 54 46 C54 53 45 55 32 55 C19 55 10 53 10 46 Z" fill="url(#slimeGrad)" stroke="#A7F3D0" stroke-width="2"/>
        <ellipse cx="22" cy="24" rx="5" ry="3" transform="rotate(-25 22 24)" fill="rgba(255,255,255,0.55)"/>
        <circle cx="24" cy="36" r="4" fill="#064E3B"/>
        <circle cx="40" cy="36" r="4" fill="#064E3B"/>
        <circle cx="23" cy="34.7" r="1.4" fill="#FFFFFF"/>
        <circle cx="39" cy="34.7" r="1.4" fill="#FFFFFF"/>
        <path d="M27 44 Q32 48 37 44" fill="none" stroke="#064E3B" stroke-width="2.4" stroke-linecap="round"/>
      </svg>`,
    },
    {
      id: 'GOBLIN',
      stage: 2,
      nameKo: '고블린 레이더',
      nameEn: 'Goblin Raider',
      title: '탐욕의 단검 약탈자',
      maxHp: 135,
      atkMultiplier: 1.0,
      accent: '#F59E0B',
      svg: `<svg viewBox="0 0 64 64" aria-hidden="true">
        <defs>
          <linearGradient id="gobSkin" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#A3E635"/>
            <stop offset="100%" stop-color="#4D7C0F"/>
          </linearGradient>
        </defs>
        <ellipse cx="32" cy="56" rx="20" ry="4.5" fill="rgba(0,0,0,0.35)"/>
        <path d="M14 26 L4 20 L12 34 Z" fill="url(#gobSkin)" stroke="#365314" stroke-width="1.8"/>
        <path d="M50 26 L60 20 L52 34 Z" fill="url(#gobSkin)" stroke="#365314" stroke-width="1.8"/>
        <path d="M16 28 C16 15 23 11 32 11 C41 11 48 15 48 28 L46 46 C46 51 40 54 32 54 C24 54 18 51 18 46 Z" fill="url(#gobSkin)" stroke="#D9F99D" stroke-width="1.8"/>
        <path d="M16 22 Q32 13 48 22 L46 14 Q32 7 18 14 Z" fill="#92400E" stroke="#F59E0B" stroke-width="1.5"/>
        <polygon points="20,30 29,33 21,36" fill="#FDE047"/>
        <polygon points="44,30 35,33 43,36" fill="#FDE047"/>
        <circle cx="24.5" cy="33" r="1.8" fill="#DC2626"/>
        <circle cx="39.5" cy="33" r="1.8" fill="#DC2626"/>
        <path d="M23 44 Q32 49 41 44" fill="none" stroke="#1A2E05" stroke-width="2.5" stroke-linecap="round"/>
        <polygon points="26,45 28,49 30,46" fill="#FFFFFF"/>
        <polygon points="34,46 36,49 38,45" fill="#FFFFFF"/>
      </svg>`,
    },
    {
      id: 'DRAGON',
      stage: 3,
      nameKo: '크림슨 드래곤',
      nameEn: 'Crimson Dragon',
      title: '심연의 화염 지배자 (BOSS)',
      maxHp: 200,
      atkMultiplier: 1.25,
      accent: '#EF4444',
      svg: `<svg viewBox="0 0 64 64" aria-hidden="true">
        <defs>
          <linearGradient id="drgGrad" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#F87171"/>
            <stop offset="50%" stop-color="#DC2626"/>
            <stop offset="100%" stop-color="#7F1D1D"/>
          </linearGradient>
        </defs>
        <ellipse cx="32" cy="57" rx="22" ry="4.5" fill="rgba(0,0,0,0.4)"/>
        <path d="M18 18 L9 6 L24 14 Z" fill="#FDE68A" stroke="#92400E" stroke-width="1.5"/>
        <path d="M46 18 L55 6 L40 14 Z" fill="#FDE68A" stroke="#92400E" stroke-width="1.5"/>
        <path d="M12 30 L4 22 L10 42 Z" fill="#991B1B"/>
        <path d="M52 30 L60 22 L54 42 Z" fill="#991B1B"/>
        <path d="M14 26 C14 16 22 12 32 12 C42 12 50 16 50 26 L46 48 C44 53 38 56 32 56 C26 56 20 53 18 48 Z" fill="url(#drgGrad)" stroke="#FCA5A5" stroke-width="1.8"/>
        <polygon points="19,29 29,33 21,36" fill="#FEF08A"/>
        <polygon points="45,29 35,33 43,36" fill="#FEF08A"/>
        <rect x="23.5" y="30.5" width="2" height="5" rx="1" fill="#7F1D1D"/>
        <rect x="38.5" y="30.5" width="2" height="5" rx="1" fill="#7F1D1D"/>
        <path d="M22 45 L27 42 L32 46 L37 42 L42 45" fill="none" stroke="#FEF08A" stroke-width="2.2" stroke-linejoin="round"/>
        <polygon points="24,45 26,51 28,45" fill="#FFFFFF"/>
        <polygon points="36,45 38,51 40,45" fill="#FFFFFF"/>
      </svg>`,
    },
  ];

  function getWeaponById(id) {
    return WEAPONS.find((w) => w.id === id) || WEAPONS[0];
  }

  const DataAPI = {
    PHASES,
    PLAYER_MAX_HP,
    STAGE_CLEAR_HEAL,
    SKILLS,
    WEAPONS,
    MONSTERS,
    getWeaponById,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = DataAPI;
  } else {
    root.SNP = root.SNP || {};
    root.SNP.Data = DataAPI;
  }
})(typeof window !== 'undefined' ? window : globalThis);
