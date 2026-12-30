/**
 * 소드 앤 포커 (오리지널 확장판) — RPG 정적 데이터
 * 7층 던전 몬스터, 무기 6종, 방패 5종, 마법 3종, 상점 강화, FSM 상태 정의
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

  const PLAYER_BASE_MAX_HP = 120;
  const STAGE_CLEAR_HEAL = 30;
  const SHOP_INN_COST = 25;
  const SHOP_HP_UP_COST = 45;
  const SHOP_HP_UP_AMOUNT = 20;
  const STATUS_TICK_DAMAGE = 5;

  const SKILLS = Object.freeze({
    REDRAW: {
      id: 'REDRAW',
      nameKo: '다시 뽑기',
      cooldown: 2,
      icon: '🔄',
      desc: '손패 4장을 모두 새 카드로 교체합니다.',
    },
    HEAL: {
      id: 'HEAL',
      nameKo: '치유',
      cooldown: 3,
      healAmount: 25,
      icon: '💚',
      desc: 'HP를 25 회복하고 독·화상 상태이상을 해제합니다.',
    },
    FIREBALL: {
      id: 'FIREBALL',
      nameKo: '화염구',
      cooldown: 4,
      damage: 18,
      burnTurns: 2,
      icon: '🔥',
      desc: '적에게 고정 피해 18을 주고 2턴간 화상(매 턴 5 피해)을 입힙니다.',
    },
  });

  const WEAPONS = [
    {
      id: 'PAIR_AXE',
      nameKo: '페어 액스',
      icon: '🪓',
      price: 0,
      starter: true,
      shortTag: '페어 +6',
      desc: '원페어·투페어 완성 시 기본 피해 +6 (초반 안정형)',
      applyLineBonus(evaluation) {
        if (evaluation.id === 'ONE_PAIR' || evaluation.id === 'TWO_PAIR') {
          return { damage: evaluation.baseDamage + 6, bonus: 6, label: '페어 액스 +6' };
        }
        return { damage: evaluation.baseDamage, bonus: 0, label: null };
      },
      applyComboBonus() {
        return { bonus: 0, label: null };
      },
      inflictStatus() {
        return null;
      },
    },
    {
      id: 'FLUSH_SWORD',
      nameKo: '플러시 소드',
      icon: '⚔️',
      price: 0,
      starter: true,
      shortTag: '플러시 +50%',
      desc: '플러시 계열(플러시·스트레이트/로열 플러시) 피해 +50%',
      applyLineBonus(evaluation) {
        if (
          evaluation.id === 'FLUSH' ||
          evaluation.id === 'STRAIGHT_FLUSH' ||
          evaluation.id === 'ROYAL_FLUSH'
        ) {
          const bonus = Math.round(evaluation.baseDamage * 0.5);
          return { damage: evaluation.baseDamage + bonus, bonus, label: '플러시 소드 +' + bonus };
        }
        return { damage: evaluation.baseDamage, bonus: 0, label: null };
      },
      applyComboBonus() {
        return { bonus: 0, label: null };
      },
      inflictStatus() {
        return null;
      },
    },
    {
      id: 'TWIN_DAGGER',
      nameKo: '트윈 대거',
      icon: '🗡️',
      price: 0,
      starter: true,
      shortTag: '콤보 +12',
      desc: '한 턴에 2줄 이상 동시 완성(콤보) 시 추가 피해 +12',
      applyLineBonus(evaluation) {
        return { damage: evaluation.baseDamage, bonus: 0, label: null };
      },
      applyComboBonus(lineCount) {
        if (lineCount >= 2) {
          return { bonus: 12, label: '트윈 대거 콤보 +12' };
        }
        return { bonus: 0, label: null };
      },
      inflictStatus() {
        return null;
      },
    },
    {
      id: 'VENOM_BLADE',
      nameKo: '맹독 단검',
      icon: '🧪',
      price: 75,
      starter: false,
      shortTag: '피해+4 · 독',
      desc: '모든 족보 피해 +4, 스트레이트 이상 완성 시 적에게 3턴 독 부여',
      applyLineBonus(evaluation) {
        return { damage: evaluation.baseDamage + 4, bonus: 4, label: '맹독 단검 +4' };
      },
      applyComboBonus() {
        return { bonus: 0, label: null };
      },
      inflictStatus(evaluation) {
        if (evaluation.rankLevel >= 4) {
          return { type: 'poison', turns: 3 };
        }
        return null;
      },
    },
    {
      id: 'SOLAR_HAMMER',
      nameKo: '태양의 망치',
      icon: '🔨',
      price: 115,
      starter: false,
      shortTag: '트리플↑ +30%',
      desc: '트리플 이상 족보 피해 +30% 및 적에게 2턴 화상 부여',
      applyLineBonus(evaluation) {
        if (evaluation.rankLevel >= 3) {
          const bonus = Math.round(evaluation.baseDamage * 0.3);
          return { damage: evaluation.baseDamage + bonus, bonus, label: '태양의 망치 +' + bonus };
        }
        return { damage: evaluation.baseDamage, bonus: 0, label: null };
      },
      applyComboBonus() {
        return { bonus: 0, label: null };
      },
      inflictStatus(evaluation) {
        if (evaluation.rankLevel >= 3) {
          return { type: 'burn', turns: 2 };
        }
        return null;
      },
    },
    {
      id: 'DRAGON_SLAYER',
      nameKo: '드래곤 슬레이어',
      icon: '🐉',
      price: 165,
      starter: false,
      shortTag: '전족보+6 · 콤보+15',
      desc: '모든 족보 피해 +6, 콤보 시 +15 추가 피해 (전설 무기)',
      applyLineBonus(evaluation) {
        return { damage: evaluation.baseDamage + 6, bonus: 6, label: '드래곤 슬레이어 +6' };
      },
      applyComboBonus(lineCount) {
        if (lineCount >= 2) {
          return { bonus: 15, label: '드래곤 콤보 +15' };
        }
        return { bonus: 0, label: null };
      },
      inflictStatus() {
        return null;
      },
    },
  ];

  const SHIELDS = [
    {
      id: 'WOOD_SHIELD',
      nameKo: '나무 방패',
      icon: '🪵',
      price: 0,
      starter: true,
      defense: 2,
      reflect: 0,
      regen: 0,
      immunePoison: false,
      shortTag: '방어 2',
      desc: '적의 공격 피해를 2 감소시킵니다.',
    },
    {
      id: 'IRON_SHIELD',
      nameKo: '강철 방패',
      icon: '🛡️',
      price: 55,
      starter: false,
      defense: 5,
      reflect: 0,
      regen: 0,
      immunePoison: false,
      shortTag: '방어 5',
      desc: '견고한 강철로 적의 공격 피해를 5 감소시킵니다.',
    },
    {
      id: 'ANTIDOTE_SHIELD',
      nameKo: '해독의 방패',
      icon: '💠',
      price: 80,
      starter: false,
      defense: 4,
      reflect: 0,
      regen: 0,
      immunePoison: true,
      shortTag: '방어 4 · 독면역',
      desc: '받는 피해 4 감소 및 독 상태이상을 완전히 차단합니다.',
    },
    {
      id: 'SPIKED_SHIELD',
      nameKo: '가시 방패',
      icon: '✴️',
      price: 110,
      starter: false,
      defense: 5,
      reflect: 7,
      regen: 0,
      immunePoison: false,
      shortTag: '방어 5 · 반사 7',
      desc: '받는 피해 5 감소, 피격 시 적에게 7의 반사 피해를 줍니다.',
    },
    {
      id: 'PALADIN_AEGIS',
      nameKo: '성기사의 이지스',
      icon: '✨',
      price: 150,
      starter: false,
      defense: 7,
      reflect: 4,
      regen: 4,
      immunePoison: true,
      shortTag: '방어 7 · 재생 4',
      desc: '받는 피해 7 감소, 독 면역, 반사 4, 매 턴 시작 시 HP +4 회복',
    },
  ];

  const MONSTERS = [
    {
      id: 'SLIME',
      floor: 1,
      nameKo: '에메랄드 슬라임',
      trait: '초보 모험가의 첫 상대',
      maxHp: 75,
      atkMultiplier: 0.7,
      armor: 0,
      goldReward: 35,
      onHitStatus: null,
      svg: `<svg viewBox="0 0 64 64" aria-hidden="true">
        <defs><radialGradient id="slimeG" cx="40%" cy="30%" r="65%"><stop offset="0%" stop-color="#6EE7B7"/><stop offset="55%" stop-color="#10B981"/><stop offset="100%" stop-color="#047857"/></radialGradient></defs>
        <ellipse cx="32" cy="55" rx="22" ry="5" fill="rgba(0,0,0,0.35)"/>
        <path d="M10 46 C10 24 20 12 32 12 C44 12 54 24 54 46 C54 53 45 55 32 55 C19 55 10 53 10 46 Z" fill="url(#slimeG)" stroke="#A7F3D0" stroke-width="2"/>
        <ellipse cx="22" cy="24" rx="5" ry="3" transform="rotate(-25 22 24)" fill="rgba(255,255,255,0.55)"/>
        <circle cx="24" cy="36" r="4" fill="#064E3B"/><circle cx="40" cy="36" r="4" fill="#064E3B"/>
        <circle cx="23" cy="34.7" r="1.4" fill="#FFF"/><circle cx="39" cy="34.7" r="1.4" fill="#FFF"/>
        <path d="M27 44 Q32 48 37 44" fill="none" stroke="#064E3B" stroke-width="2.4" stroke-linecap="round"/>
      </svg>`,
    },
    {
      id: 'SKELETON',
      floor: 2,
      nameKo: '해골 궁수',
      trait: '날카로운 뼈화살 공격',
      maxHp: 105,
      atkMultiplier: 0.85,
      armor: 1,
      goldReward: 50,
      onHitStatus: null,
      svg: `<svg viewBox="0 0 64 64" aria-hidden="true">
        <ellipse cx="32" cy="56" rx="18" ry="4" fill="rgba(0,0,0,0.35)"/>
        <path d="M18 28 C18 14 24 10 32 10 C40 10 46 14 46 28 C46 35 42 39 40 42 L40 50 L24 50 L24 42 C22 39 18 35 18 28 Z" fill="#E2E8F0" stroke="#94A3B8" stroke-width="2"/>
        <circle cx="25" cy="28" r="5" fill="#0F172A"/><circle cx="39" cy="28" r="5" fill="#0F172A"/>
        <circle cx="25" cy="28" r="2" fill="#38BDF8"/><circle cx="39" cy="28" r="2" fill="#38BDF8"/>
        <polygon points="32,33 29,39 35,39" fill="#334155"/>
        <line x1="27" y1="44" x2="27" y2="50" stroke="#334155" stroke-width="2"/>
        <line x1="32" y1="44" x2="32" y2="50" stroke="#334155" stroke-width="2"/>
        <line x1="37" y1="44" x2="37" y2="50" stroke="#334155" stroke-width="2"/>
      </svg>`,
    },
    {
      id: 'VENOM_BAT',
      floor: 3,
      nameKo: '맹독 박쥐',
      trait: '공격 시 독(2턴) 부여',
      maxHp: 125,
      atkMultiplier: 0.9,
      armor: 0,
      goldReward: 65,
      onHitStatus: { type: 'poison', turns: 2, chance: 0.65 },
      svg: `<svg viewBox="0 0 64 64" aria-hidden="true">
        <path d="M4 22 Q16 14 24 28 L20 40 Q10 34 4 22 Z" fill="#6D28D9" stroke="#C4B5FD" stroke-width="1.5"/>
        <path d="M60 22 Q48 14 40 28 L44 40 Q54 34 60 22 Z" fill="#6D28D9" stroke="#C4B5FD" stroke-width="1.5"/>
        <path d="M22 14 L26 24 L38 24 L42 14 L44 34 C44 44 39 50 32 50 C25 50 20 44 20 34 Z" fill="#4C1D95" stroke="#A78BFA" stroke-width="1.8"/>
        <circle cx="27" cy="33" r="3.2" fill="#4ADE80"/><circle cx="37" cy="33" r="3.2" fill="#4ADE80"/>
        <polygon points="28,41 30,46 32,41" fill="#FFF"/><polygon points="32,41 34,46 36,41" fill="#FFF"/>
      </svg>`,
    },
    {
      id: 'GOBLIN',
      floor: 4,
      nameKo: '고블린 약탈자',
      trait: '탐욕의 단검 전사',
      maxHp: 155,
      atkMultiplier: 1.0,
      armor: 2,
      goldReward: 85,
      onHitStatus: null,
      svg: `<svg viewBox="0 0 64 64" aria-hidden="true">
        <defs><linearGradient id="gobS" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#A3E635"/><stop offset="100%" stop-color="#4D7C0F"/></linearGradient></defs>
        <ellipse cx="32" cy="56" rx="20" ry="4.5" fill="rgba(0,0,0,0.35)"/>
        <path d="M14 26 L4 20 L12 34 Z" fill="url(#gobS)" stroke="#365314" stroke-width="1.8"/>
        <path d="M50 26 L60 20 L52 34 Z" fill="url(#gobS)" stroke="#365314" stroke-width="1.8"/>
        <path d="M16 28 C16 15 23 11 32 11 C41 11 48 15 48 28 L46 46 C46 51 40 54 32 54 C24 54 18 51 18 46 Z" fill="url(#gobS)" stroke="#D9F99D" stroke-width="1.8"/>
        <path d="M16 22 Q32 13 48 22 L46 14 Q32 7 18 14 Z" fill="#92400E" stroke="#F59E0B" stroke-width="1.5"/>
        <polygon points="20,30 29,33 21,36" fill="#FDE047"/><polygon points="44,30 35,33 43,36" fill="#FDE047"/>
        <circle cx="24.5" cy="33" r="1.8" fill="#DC2626"/><circle cx="39.5" cy="33" r="1.8" fill="#DC2626"/>
        <path d="M23 44 Q32 49 41 44" fill="none" stroke="#1A2E05" stroke-width="2.5" stroke-linecap="round"/>
      </svg>`,
    },
    {
      id: 'GOLEM',
      floor: 5,
      nameKo: '용암 골렘',
      trait: '방어력 4 · 공격 시 화상',
      maxHp: 190,
      atkMultiplier: 1.1,
      armor: 4,
      goldReward: 110,
      onHitStatus: { type: 'burn', turns: 2, chance: 0.55 },
      svg: `<svg viewBox="0 0 64 64" aria-hidden="true">
        <polygon points="18,12 46,12 54,28 48,52 16,52 10,28" fill="#475569" stroke="#F97316" stroke-width="2.2"/>
        <path d="M20 20 L30 28 L24 44" fill="none" stroke="#FB923C" stroke-width="2"/>
        <path d="M44 18 L36 30 L42 46" fill="none" stroke="#FB923C" stroke-width="2"/>
        <rect x="20" y="25" width="8" height="4" rx="1" fill="#FDE047"/>
        <rect x="36" y="25" width="8" height="4" rx="1" fill="#FDE047"/>
        <rect x="24" y="40" width="16" height="4" rx="1" fill="#F97316"/>
      </svg>`,
    },
    {
      id: 'DARK_KNIGHT',
      floor: 6,
      nameKo: '심연의 흑기사',
      trait: '방어력 3 · 독과 저주의 검',
      maxHp: 225,
      atkMultiplier: 1.2,
      armor: 3,
      goldReward: 145,
      onHitStatus: { type: 'poison', turns: 3, chance: 0.7 },
      svg: `<svg viewBox="0 0 64 64" aria-hidden="true">
        <path d="M18 14 L10 6 L22 22 Z" fill="#94A3B8"/><path d="M46 14 L54 6 L42 22 Z" fill="#94A3B8"/>
        <path d="M16 24 C16 14 23 10 32 10 C41 10 48 14 48 24 L46 50 L32 56 L18 50 Z" fill="#1E293B" stroke="#818CF8" stroke-width="2"/>
        <path d="M20 30 L44 30 L42 36 L22 36 Z" fill="#020617"/>
        <circle cx="26" cy="33" r="2.2" fill="#F43F5E"/><circle cx="38" cy="33" r="2.2" fill="#F43F5E"/>
        <line x1="32" y1="36" x2="32" y2="52" stroke="#6366F1" stroke-width="2"/>
      </svg>`,
    },
    {
      id: 'DRAGON',
      floor: 7,
      nameKo: '크림슨 드래곤',
      trait: '최종 보스 · 방어 4 · 화상',
      maxHp: 280,
      atkMultiplier: 1.35,
      armor: 4,
      goldReward: 300,
      onHitStatus: { type: 'burn', turns: 3, chance: 0.75 },
      svg: `<svg viewBox="0 0 64 64" aria-hidden="true">
        <defs><linearGradient id="drgG" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#F87171"/><stop offset="50%" stop-color="#DC2626"/><stop offset="100%" stop-color="#7F1D1D"/></linearGradient></defs>
        <ellipse cx="32" cy="57" rx="22" ry="4.5" fill="rgba(0,0,0,0.4)"/>
        <path d="M18 18 L9 6 L24 14 Z" fill="#FDE68A" stroke="#92400E" stroke-width="1.5"/>
        <path d="M46 18 L55 6 L40 14 Z" fill="#FDE68A" stroke="#92400E" stroke-width="1.5"/>
        <path d="M12 30 L4 22 L10 42 Z" fill="#991B1B"/><path d="M52 30 L60 22 L54 42 Z" fill="#991B1B"/>
        <path d="M14 26 C14 16 22 12 32 12 C42 12 50 16 50 26 L46 48 C44 53 38 56 32 56 C26 56 20 53 18 48 Z" fill="url(#drgG)" stroke="#FCA5A5" stroke-width="1.8"/>
        <polygon points="19,29 29,33 21,36" fill="#FEF08A"/><polygon points="45,29 35,33 43,36" fill="#FEF08A"/>
        <rect x="23.5" y="30.5" width="2" height="5" rx="1" fill="#7F1D1D"/><rect x="38.5" y="30.5" width="2" height="5" rx="1" fill="#7F1D1D"/>
        <path d="M22 45 L27 42 L32 46 L37 42 L42 45" fill="none" stroke="#FEF08A" stroke-width="2.2" stroke-linejoin="round"/>
      </svg>`,
    },
  ];

  function getWeaponById(id) {
    return WEAPONS.find((w) => w.id === id) || WEAPONS[0];
  }

  function getShieldById(id) {
    return SHIELDS.find((s) => s.id === id) || SHIELDS[0];
  }

  const DataAPI = {
    PHASES,
    PLAYER_BASE_MAX_HP,
    PLAYER_MAX_HP: PLAYER_BASE_MAX_HP,
    STAGE_CLEAR_HEAL,
    SHOP_INN_COST,
    SHOP_HP_UP_COST,
    SHOP_HP_UP_AMOUNT,
    STATUS_TICK_DAMAGE,
    SKILLS,
    WEAPONS,
    SHIELDS,
    MONSTERS,
    getWeaponById,
    getShieldById,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = DataAPI;
  } else {
    root.SNP = root.SNP || {};
    root.SNP.Data = DataAPI;
  }
})(typeof window !== 'undefined' ? window : globalThis);
