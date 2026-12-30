/**
 * 소드 앤 포커 (정통 메커니즘 에디션) — RPG 정적 데이터
 * - 무기별 고유 10족보 데미지 표 & 특수효과 (최대 3개 동시 휴대·전투 중 교체)
 * - 방패 6종 (방어·반사·상태이상 면역·재생·고족보 경감)
 * - 마나(MP) 기반 보드 조작 마법 4종 (보드 카드 교체·손패 교체·치유·번개)
 * - 5층 분기형 던전 노드 맵 & 오리지널 SVG 몬스터 10종
 */
(function (root) {
  'use strict';

  const PHASES = Object.freeze({
    TITLE: 'TITLE',
    DUNGEON_MAP: 'DUNGEON_MAP',
    SHOP: 'SHOP',
    EVENT: 'EVENT',
    PLAYER_TURN: 'PLAYER_TURN',
    SWAP_SELECT: 'SWAP_SELECT',
    RESOLVING_PLAYER: 'RESOLVING_PLAYER',
    ENEMY_TURN: 'ENEMY_TURN',
    RESOLVING_ENEMY: 'RESOLVING_ENEMY',
    BATTLE_VICTORY: 'BATTLE_VICTORY',
    VICTORY: 'VICTORY',
    GAME_OVER: 'GAME_OVER',
  });

  const PLAYER_BASE_MAX_HP = 120;
  const PLAYER_MAX_MP = 100;
  const MAX_EQUIPPED_WEAPONS = 3;
  const STATUS_TICK_DAMAGE = 6;
  const SHOP_INN_COST = 25;
  const SHOP_HP_UP_COST = 50;
  const SHOP_HP_UP_AMOUNT = 25;

  const HAND_MP_GAIN = {
    HIGH_CARD: 8,
    ONE_PAIR: 12,
    TWO_PAIR: 16,
    THREE_OF_A_KIND: 20,
    STRAIGHT: 24,
    FLUSH: 26,
    FULL_HOUSE: 30,
    FOUR_OF_A_KIND: 36,
    STRAIGHT_FLUSH: 45,
    ROYAL_FLUSH: 60,
  };

  const HAND_COIN_GAIN = {
    HIGH_CARD: 1,
    ONE_PAIR: 2,
    TWO_PAIR: 4,
    THREE_OF_A_KIND: 6,
    STRAIGHT: 9,
    FLUSH: 11,
    FULL_HOUSE: 15,
    FOUR_OF_A_KIND: 22,
    STRAIGHT_FLUSH: 35,
    ROYAL_FLUSH: 50,
  };

  const MAGIC_SPELLS = Object.freeze({
    SWAP_BOARD: {
      id: 'SWAP_BOARD',
      nameKo: '보드 교체',
      shortKo: '교체',
      mpCost: 25,
      icon: '🔀',
      desc: '보드 위의 카드 2장을 선택해 서로 위치를 맞바꿉니다.',
    },
    REDRAW: {
      id: 'REDRAW',
      nameKo: '손패 교체',
      shortKo: '뽑기',
      mpCost: 20,
      icon: '🔄',
      desc: '손패 4장을 모두 버리고 덱에서 새로 4장을 뽑습니다.',
    },
    HEAL: {
      id: 'HEAL',
      nameKo: '치유의 빛',
      shortKo: '치유',
      mpCost: 30,
      icon: '💚',
      healAmount: 30,
      desc: '체력을 30 회복하고 독·화상 상태이상을 해제합니다.',
    },
    LIGHTNING: {
      id: 'LIGHTNING',
      nameKo: '번개 낙하',
      shortKo: '번개',
      mpCost: 35,
      icon: '⚡',
      damage: 22,
      stunChance: 0.5,
      desc: '방어 무시 고정 피해 22 + 50% 확률로 적 1턴 기절',
    },
  });

  const WEAPONS = [
    {
      id: 'IRON_SWORD',
      nameKo: '기사의 철검',
      shortKo: '철검',
      icon: '⚔️',
      price: 0,
      starter: true,
      shortTag: '균형형',
      desc: '모든 족보가 고르게 강한 기본 검 (스트레이트·플러시 우수)',
      handDamages: {
        HIGH_CARD: 2,
        ONE_PAIR: 6,
        TWO_PAIR: 12,
        THREE_OF_A_KIND: 20,
        STRAIGHT: 32,
        FLUSH: 38,
        FULL_HOUSE: 50,
        FOUR_OF_A_KIND: 72,
        STRAIGHT_FLUSH: 105,
        ROYAL_FLUSH: 140,
      },
      comboBonus: 0,
      lifestealPct: 0,
      inflictStatus: null,
    },
    {
      id: 'BATTLE_AXE',
      nameKo: '전투 도끼',
      shortKo: '도끼',
      icon: '🪓',
      price: 0,
      starter: true,
      shortTag: '페어·트리플',
      desc: '원페어(10)·투페어(18)·트리플(28)·풀하우스(56) 특화 도끼',
      handDamages: {
        HIGH_CARD: 2,
        ONE_PAIR: 10,
        TWO_PAIR: 18,
        THREE_OF_A_KIND: 28,
        STRAIGHT: 24,
        FLUSH: 26,
        FULL_HOUSE: 56,
        FOUR_OF_A_KIND: 82,
        STRAIGHT_FLUSH: 96,
        ROYAL_FLUSH: 125,
      },
      comboBonus: 0,
      lifestealPct: 0,
      inflictStatus: null,
    },
    {
      id: 'FLUSH_RAPIER',
      nameKo: '맹독 레이피어',
      shortKo: '레이피어',
      icon: '🤺',
      price: 65,
      starter: false,
      shortTag: '플러시·독',
      desc: '스트레이트(38)·플러시(52) 특화, 스트레이트↑ 완성 시 독 3턴',
      handDamages: {
        HIGH_CARD: 2,
        ONE_PAIR: 5,
        TWO_PAIR: 11,
        THREE_OF_A_KIND: 18,
        STRAIGHT: 38,
        FLUSH: 52,
        FULL_HOUSE: 48,
        FOUR_OF_A_KIND: 70,
        STRAIGHT_FLUSH: 135,
        ROYAL_FLUSH: 180,
      },
      comboBonus: 0,
      lifestealPct: 0,
      inflictStatus(ev) {
        return ev.rankLevel >= 4 ? { type: 'poison', turns: 3 } : null;
      },
    },
    {
      id: 'TWIN_DAGGER',
      nameKo: '쌍둥이 단검',
      shortKo: '쌍단검',
      icon: '🗡️',
      price: 75,
      starter: false,
      shortTag: '콤보 +18',
      desc: '2줄 이상 동시 완성(콤보) 시 추가 피해 +18 및 코인 보너스',
      handDamages: {
        HIGH_CARD: 3,
        ONE_PAIR: 7,
        TWO_PAIR: 14,
        THREE_OF_A_KIND: 21,
        STRAIGHT: 30,
        FLUSH: 36,
        FULL_HOUSE: 48,
        FOUR_OF_A_KIND: 72,
        STRAIGHT_FLUSH: 110,
        ROYAL_FLUSH: 150,
      },
      comboBonus: 18,
      lifestealPct: 0,
      inflictStatus: null,
    },
    {
      id: 'WAR_HAMMER',
      nameKo: '천둥 망치',
      shortKo: '망치',
      icon: '🔨',
      price: 110,
      starter: false,
      shortTag: '트리플↑ 기절',
      desc: '트리플(30)·풀하우스(62) 강타, 트리플↑ 완성 시 적 1턴 기절!',
      handDamages: {
        HIGH_CARD: 2,
        ONE_PAIR: 8,
        TWO_PAIR: 16,
        THREE_OF_A_KIND: 30,
        STRAIGHT: 28,
        FLUSH: 32,
        FULL_HOUSE: 62,
        FOUR_OF_A_KIND: 92,
        STRAIGHT_FLUSH: 120,
        ROYAL_FLUSH: 160,
      },
      comboBonus: 0,
      lifestealPct: 0,
      inflictStatus(ev) {
        return ev.rankLevel >= 3 ? { type: 'stun', turns: 1 } : null;
      },
    },
    {
      id: 'VAMPIRE_BLADE',
      nameKo: '흡혈의 대검',
      shortKo: '흡혈검',
      icon: '🩸',
      price: 145,
      starter: false,
      shortTag: '피해 30% 흡혈',
      desc: '강력한 전체 족보 피해 + 가한 최종 피해의 30%만큼 체력 흡수',
      handDamages: {
        HIGH_CARD: 3,
        ONE_PAIR: 9,
        TWO_PAIR: 17,
        THREE_OF_A_KIND: 25,
        STRAIGHT: 38,
        FLUSH: 46,
        FULL_HOUSE: 60,
        FOUR_OF_A_KIND: 88,
        STRAIGHT_FLUSH: 130,
        ROYAL_FLUSH: 175,
      },
      comboBonus: 6,
      lifestealPct: 0.3,
      inflictStatus: null,
    },
    {
      id: 'DRAGON_SLAYER',
      nameKo: '드래곤 슬레이어',
      shortKo: '용살검',
      icon: '🐉',
      price: 195,
      starter: false,
      shortTag: '전설 · 화상 · 콤보+20',
      desc: '전 족보 최강 화력 + 콤보 +20 + 투페어↑ 완성 시 화상 3턴',
      handDamages: {
        HIGH_CARD: 4,
        ONE_PAIR: 12,
        TWO_PAIR: 22,
        THREE_OF_A_KIND: 34,
        STRAIGHT: 48,
        FLUSH: 58,
        FULL_HOUSE: 74,
        FOUR_OF_A_KIND: 108,
        STRAIGHT_FLUSH: 155,
        ROYAL_FLUSH: 220,
      },
      comboBonus: 20,
      lifestealPct: 0.1,
      inflictStatus(ev) {
        return ev.rankLevel >= 2 ? { type: 'burn', turns: 3 } : null;
      },
    },
  ];

  function getWeaponLineDamage(weapon, evaluation) {
    const table = weapon && weapon.handDamages;
    if (table && typeof table[evaluation.id] === 'number') {
      return table[evaluation.id];
    }
    return evaluation.baseDamage;
  }

  const SHIELDS = [
    {
      id: 'WOOD_SHIELD',
      nameKo: '나무 방패',
      shortKo: '나무방패',
      icon: '🪵',
      price: 0,
      starter: true,
      defense: 2,
      highHandBonusDef: 0,
      reflectPct: 0,
      regen: 0,
      immunePoison: false,
      shortTag: '방어 2',
      desc: '적의 공격 피해를 2 감소시킵니다.',
    },
    {
      id: 'IRON_SHIELD',
      nameKo: '강철 방패',
      shortKo: '강철방패',
      icon: '🛡️',
      price: 55,
      starter: false,
      defense: 5,
      highHandBonusDef: 3,
      reflectPct: 0,
      regen: 0,
      immunePoison: false,
      shortTag: '방5 · 강공+3',
      desc: '기본 방어 5, 적이 투페어 이상 완성 시 추가 방어 +3',
    },
    {
      id: 'ANTIDOTE_SHIELD',
      nameKo: '해독의 방패',
      shortKo: '해독방패',
      icon: '💠',
      price: 80,
      starter: false,
      defense: 4,
      highHandBonusDef: 2,
      reflectPct: 0,
      regen: 0,
      immunePoison: true,
      shortTag: '방4 · 독면역',
      desc: '방어 4(강공+2) 및 독 상태이상 완전 면역',
    },
    {
      id: 'MIRROR_SHIELD',
      nameKo: '거울 방패',
      shortKo: '거울방패',
      icon: '🪞',
      price: 115,
      starter: false,
      defense: 5,
      highHandBonusDef: 3,
      reflectPct: 0.4,
      regen: 0,
      immunePoison: false,
      shortTag: '방5 · 40% 반사',
      desc: '방어 5, 피격 시 원래 피해의 40%를 적에게 반사!',
    },
    {
      id: 'PALADIN_AEGIS',
      nameKo: '성기사의 이지스',
      shortKo: '이지스',
      icon: '✨',
      price: 160,
      starter: false,
      defense: 7,
      highHandBonusDef: 5,
      reflectPct: 0.25,
      regen: 5,
      immunePoison: true,
      shortTag: '방7·재생5·반사',
      desc: '방어 7(강공+5), 독 면역, 25% 반사, 매 턴 체력 +5 재생',
    },
  ];

  const MONSTERS = {
    SLIME: {
      id: 'SLIME',
      nameKo: '에메랄드 슬라임',
      trait: '던전 입구의 점액체',
      maxHp: 68,
      atkMultiplier: 0.65,
      armor: 0,
      goldReward: 24,
      onHitStatus: null,
      svg: `<svg viewBox="0 0 64 64"><defs><radialGradient id="slG" cx="40%" cy="30%" r="65%"><stop offset="0%" stop-color="#6EE7B7"/><stop offset="55%" stop-color="#10B981"/><stop offset="100%" stop-color="#047857"/></radialGradient></defs><ellipse cx="32" cy="55" rx="22" ry="5" fill="rgba(0,0,0,0.35)"/><path d="M10 46 C10 24 20 12 32 12 C44 12 54 24 54 46 C54 53 45 55 32 55 C19 55 10 53 10 46 Z" fill="url(#slG)" stroke="#A7F3D0" stroke-width="2"/><ellipse cx="22" cy="24" rx="5" ry="3" transform="rotate(-25 22 24)" fill="rgba(255,255,255,0.55)"/><circle cx="24" cy="36" r="4" fill="#064E3B"/><circle cx="40" cy="36" r="4" fill="#064E3B"/><circle cx="23" cy="34.7" r="1.4" fill="#FFF"/><circle cx="39" cy="34.7" r="1.4" fill="#FFF"/><path d="M27 44 Q32 48 37 44" fill="none" stroke="#064E3B" stroke-width="2.4" stroke-linecap="round"/></svg>`,
    },
    GOBLIN_SCOUT: {
      id: 'GOBLIN_SCOUT',
      nameKo: '고블린 척후병',
      trait: '빠른 단검 습격',
      maxHp: 85,
      atkMultiplier: 0.78,
      armor: 1,
      goldReward: 32,
      onHitStatus: null,
      svg: `<svg viewBox="0 0 64 64"><defs><linearGradient id="gbS" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#A3E635"/><stop offset="100%" stop-color="#4D7C0F"/></linearGradient></defs><ellipse cx="32" cy="56" rx="20" ry="4.5" fill="rgba(0,0,0,0.35)"/><path d="M14 26 L4 20 L12 34 Z" fill="url(#gbS)" stroke="#365314" stroke-width="1.8"/><path d="M50 26 L60 20 L52 34 Z" fill="url(#gbS)" stroke="#365314" stroke-width="1.8"/><path d="M16 28 C16 15 23 11 32 11 C41 11 48 15 48 28 L46 46 C46 51 40 54 32 54 C24 54 18 51 18 46 Z" fill="url(#gbS)" stroke="#D9F99D" stroke-width="1.8"/><polygon points="20,30 29,33 21,36" fill="#FDE047"/><polygon points="44,30 35,33 43,36" fill="#FDE047"/><circle cx="24.5" cy="33" r="1.8" fill="#DC2626"/><circle cx="39.5" cy="33" r="1.8" fill="#DC2626"/><path d="M23 44 Q32 49 41 44" fill="none" stroke="#1A2E05" stroke-width="2.5" stroke-linecap="round"/></svg>`,
    },
    GOBLIN_KING: {
      id: 'GOBLIN_KING',
      nameKo: '고블린 족장 (1F 보스)',
      trait: '1층 보스 · 황금 왕관',
      maxHp: 118,
      atkMultiplier: 0.9,
      armor: 2,
      goldReward: 55,
      onHitStatus: null,
      svg: `<svg viewBox="0 0 64 64"><path d="M18 18 L22 7 L32 14 L42 7 L46 18 Z" fill="#FBBF24" stroke="#92400E" stroke-width="1.6"/><path d="M14 28 L4 22 L12 36 Z" fill="#65A30D"/><path d="M50 28 L60 22 L52 36 Z" fill="#65A30D"/><path d="M15 28 C15 17 22 14 32 14 C42 14 49 17 49 28 L47 48 C47 53 40 56 32 56 C24 56 17 53 17 48 Z" fill="#65A30D" stroke="#FDE68A" stroke-width="2"/><polygon points="20,31 29,34 21,37" fill="#FEF08A"/><polygon points="44,31 35,34 43,37" fill="#FEF08A"/><circle cx="24.5" cy="34" r="2" fill="#B91C1C"/><circle cx="39.5" cy="34" r="2" fill="#B91C1C"/><path d="M22 46 Q32 51 42 46" fill="none" stroke="#1A2E05" stroke-width="2.6"/></svg>`,
    },
    SKELETON: {
      id: 'SKELETON',
      nameKo: '해골 궁수',
      trait: '방어 2 · 날카로운 뼈화살',
      maxHp: 115,
      atkMultiplier: 0.92,
      armor: 2,
      goldReward: 42,
      onHitStatus: null,
      svg: `<svg viewBox="0 0 64 64"><ellipse cx="32" cy="56" rx="18" ry="4" fill="rgba(0,0,0,0.35)"/><path d="M18 28 C18 14 24 10 32 10 C40 10 46 14 46 28 C46 35 42 39 40 42 L40 50 L24 50 L24 42 C22 39 18 35 18 28 Z" fill="#E2E8F0" stroke="#94A3B8" stroke-width="2"/><circle cx="25" cy="28" r="5" fill="#0F172A"/><circle cx="39" cy="28" r="5" fill="#0F172A"/><circle cx="25" cy="28" r="2" fill="#38BDF8"/><circle cx="39" cy="28" r="2" fill="#38BDF8"/><polygon points="32,33 29,39 35,39" fill="#334155"/><line x1="27" y1="44" x2="27" y2="50" stroke="#334155" stroke-width="2"/><line x1="32" y1="44" x2="32" y2="50" stroke="#334155" stroke-width="2"/><line x1="37" y1="44" x2="37" y2="50" stroke="#334155" stroke-width="2"/></svg>`,
    },
    VENOM_SPIDER: {
      id: 'VENOM_SPIDER',
      nameKo: '맹독 거미',
      trait: '공격 시 독(2턴) 부여',
      maxHp: 130,
      atkMultiplier: 0.95,
      armor: 1,
      goldReward: 50,
      onHitStatus: { type: 'poison', turns: 2, chance: 0.65 },
      svg: `<svg viewBox="0 0 64 64"><path d="M16 26 L6 16 M16 34 L4 34 M16 42 L8 52 M48 26 L58 16 M48 34 L60 34 M48 42 L56 52" stroke="#A78BFA" stroke-width="3" stroke-linecap="round"/><ellipse cx="32" cy="34" rx="17" ry="15" fill="#4C1D95" stroke="#C4B5FD" stroke-width="2"/><circle cx="26" cy="31" r="3" fill="#4ADE80"/><circle cx="38" cy="31" r="3" fill="#4ADE80"/><circle cx="21" cy="35" r="2" fill="#4ADE80"/><circle cx="43" cy="35" r="2" fill="#4ADE80"/><polygon points="27,42 30,48 32,42" fill="#FFF"/><polygon points="32,42 34,48 37,42" fill="#FFF"/></svg>`,
    },
    LICH_LORD: {
      id: 'LICH_LORD',
      nameKo: '저주의 리치 (2F 보스)',
      trait: '2층 보스 · 독 마법',
      maxHp: 170,
      atkMultiplier: 1.05,
      armor: 3,
      goldReward: 85,
      onHitStatus: { type: 'poison', turns: 3, chance: 0.6 },
      svg: `<svg viewBox="0 0 64 64"><path d="M12 24 L32 6 L52 24 L46 54 L18 54 Z" fill="#312E81" stroke="#A5B4FC" stroke-width="2"/><circle cx="32" cy="28" r="11" fill="#E2E8F0"/><circle cx="27" cy="27" r="3" fill="#0F172A"/><circle cx="37" cy="27" r="3" fill="#0F172A"/><circle cx="27" cy="27" r="1.4" fill="#A855F7"/><circle cx="37" cy="27" r="1.4" fill="#A855F7"/><path d="M26 35 L38 35" stroke="#0F172A" stroke-width="2"/></svg>`,
    },
    LAVA_GOLEM: {
      id: 'LAVA_GOLEM',
      nameKo: '용암 골렘',
      trait: '방어 5 · 화상 부여',
      maxHp: 195,
      atkMultiplier: 1.12,
      armor: 5,
      goldReward: 78,
      onHitStatus: { type: 'burn', turns: 2, chance: 0.55 },
      svg: `<svg viewBox="0 0 64 64"><polygon points="18,12 46,12 54,28 48,52 16,52 10,28" fill="#475569" stroke="#F97316" stroke-width="2.2"/><path d="M20 20 L30 28 L24 44" fill="none" stroke="#FB923C" stroke-width="2"/><path d="M44 18 L36 30 L42 46" fill="none" stroke="#FB923C" stroke-width="2"/><rect x="20" y="25" width="8" height="4" rx="1" fill="#FDE047"/><rect x="36" y="25" width="8" height="4" rx="1" fill="#FDE047"/><rect x="24" y="40" width="16" height="4" rx="1" fill="#F97316"/></svg>`,
    },
    DARK_KNIGHT: {
      id: 'DARK_KNIGHT',
      nameKo: '심연의 흑기사 (3F 보스)',
      trait: '3층 보스 · 방어 4 · 독',
      maxHp: 245,
      atkMultiplier: 1.22,
      armor: 4,
      goldReward: 120,
      onHitStatus: { type: 'poison', turns: 3, chance: 0.65 },
      svg: `<svg viewBox="0 0 64 64"><path d="M18 14 L10 6 L22 22 Z" fill="#94A3B8"/><path d="M46 14 L54 6 L42 22 Z" fill="#94A3B8"/><path d="M16 24 C16 14 23 10 32 10 C41 10 48 14 48 24 L46 50 L32 56 L18 50 Z" fill="#1E293B" stroke="#818CF8" stroke-width="2"/><path d="M20 30 L44 30 L42 36 L22 36 Z" fill="#020617"/><circle cx="26" cy="33" r="2.2" fill="#F43F5E"/><circle cx="38" cy="33" r="2.2" fill="#F43F5E"/><line x1="32" y1="36" x2="32" y2="52" stroke="#6366F1" stroke-width="2"/></svg>`,
    },
    WYVERN: {
      id: 'WYVERN',
      nameKo: '화염 와이번',
      trait: '방어 4 · 화상 3턴',
      maxHp: 230,
      atkMultiplier: 1.25,
      armor: 4,
      goldReward: 105,
      onHitStatus: { type: 'burn', turns: 3, chance: 0.65 },
      svg: `<svg viewBox="0 0 64 64"><path d="M4 18 L24 30 L12 44 Z" fill="#EA580C" stroke="#FDBA74" stroke-width="1.5"/><path d="M60 18 L40 30 L52 44 Z" fill="#EA580C" stroke="#FDBA74" stroke-width="1.5"/><path d="M20 18 L32 10 L44 18 L42 46 L32 54 L22 46 Z" fill="#C2410C" stroke="#FED7AA" stroke-width="2"/><circle cx="26" cy="28" r="3" fill="#FEF08A"/><circle cx="38" cy="28" r="3" fill="#FEF08A"/><path d="M25 40 L32 45 L39 40" fill="none" stroke="#FEF08A" stroke-width="2.2"/></svg>`,
    },
    CRIMSON_DRAGON: {
      id: 'CRIMSON_DRAGON',
      nameKo: '크림슨 드래곤 (최종 보스)',
      trait: '4층 최종 보스 · 방어 5 · 화상',
      maxHp: 320,
      atkMultiplier: 1.38,
      armor: 5,
      goldReward: 300,
      onHitStatus: { type: 'burn', turns: 3, chance: 0.75 },
      svg: `<svg viewBox="0 0 64 64"><defs><linearGradient id="drG" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#F87171"/><stop offset="50%" stop-color="#DC2626"/><stop offset="100%" stop-color="#7F1D1D"/></linearGradient></defs><ellipse cx="32" cy="57" rx="22" ry="4.5" fill="rgba(0,0,0,0.4)"/><path d="M18 18 L9 6 L24 14 Z" fill="#FDE68A" stroke="#92400E" stroke-width="1.5"/><path d="M46 18 L55 6 L40 14 Z" fill="#FDE68A" stroke="#92400E" stroke-width="1.5"/><path d="M12 30 L4 22 L10 42 Z" fill="#991B1B"/><path d="M52 30 L60 22 L54 42 Z" fill="#991B1B"/><path d="M14 26 C14 16 22 12 32 12 C42 12 50 16 50 26 L46 48 C44 53 38 56 32 56 C26 56 20 53 18 48 Z" fill="url(#drG)" stroke="#FCA5A5" stroke-width="1.8"/><polygon points="19,29 29,33 21,36" fill="#FEF08A"/><polygon points="45,29 35,33 43,36" fill="#FEF08A"/><rect x="23.5" y="30.5" width="2" height="5" rx="1" fill="#7F1D1D"/><rect x="38.5" y="30.5" width="2" height="5" rx="1" fill="#7F1D1D"/><path d="M22 45 L27 42 L32 46 L37 42 L42 45" fill="none" stroke="#FEF08A" stroke-width="2.2" stroke-linejoin="round"/></svg>`,
    },
  };

  /**
   * 4층 분기형 던전 노드 맵
   * 각 노드는 type('battle'|'elite'|'chest'|'fountain'|'shop'|'boss')과 next(다음 선택 가능 노드 ID)를 가짐
   */
  const DUNGEON_FLOORS = [
    {
      floor: 1,
      nameKo: '1층 · 잊혀진 지하 입구',
      nodes: [
        { id: '1-1', row: 0, col: 1, type: 'battle', label: '슬라임 전투', monsterId: 'SLIME', next: ['1-2a', '1-2b'] },
        { id: '1-2a', row: 1, col: 0, type: 'battle', label: '고블린 척후병', monsterId: 'GOBLIN_SCOUT', next: ['1-3'] },
        { id: '1-2b', row: 1, col: 2, type: 'chest', label: '보물 상자', gold: 45, next: ['1-3'] },
        { id: '1-3', row: 2, col: 1, type: 'shop', label: '대장간 상점', next: ['1-4'] },
        { id: '1-4', row: 3, col: 1, type: 'boss', label: '고블린 족장', monsterId: 'GOBLIN_KING', next: [] },
      ],
    },
    {
      floor: 2,
      nameKo: '2층 · 맹독의 지하묘지',
      nodes: [
        { id: '2-1', row: 0, col: 1, type: 'battle', label: '해골 궁수', monsterId: 'SKELETON', next: ['2-2a', '2-2b'] },
        { id: '2-2a', row: 1, col: 0, type: 'battle', label: '맹독 거미', monsterId: 'VENOM_SPIDER', next: ['2-3a', '2-3b'] },
        { id: '2-2b', row: 1, col: 2, type: 'fountain', label: '치유의 샘', healPct: 0.5, mpGain: 40, next: ['2-3b'] },
        { id: '2-3a', row: 2, col: 0, type: 'chest', label: '황금 상자', gold: 70, next: ['2-4'] },
        { id: '2-3b', row: 2, col: 2, type: 'shop', label: '대장간 상점', next: ['2-4'] },
        { id: '2-4', row: 3, col: 1, type: 'boss', label: '저주의 리치', monsterId: 'LICH_LORD', next: [] },
      ],
    },
    {
      floor: 3,
      nameKo: '3층 · 용암 성채',
      nodes: [
        { id: '3-1', row: 0, col: 1, type: 'battle', label: '용암 골렘', monsterId: 'LAVA_GOLEM', next: ['3-2a', '3-2b'] },
        { id: '3-2a', row: 1, col: 0, type: 'chest', label: '고대 보물상자', gold: 95, next: ['3-3'] },
        { id: '3-2b', row: 1, col: 2, type: 'fountain', label: '성스러운 샘', healPct: 0.65, mpGain: 60, next: ['3-3'] },
        { id: '3-3', row: 2, col: 1, type: 'shop', label: '대장간 상점', next: ['3-4'] },
        { id: '3-4', row: 3, col: 1, type: 'boss', label: '심연의 흑기사', monsterId: 'DARK_KNIGHT', next: [] },
      ],
    },
    {
      floor: 4,
      nameKo: '4층 · 드래곤의 심연',
      nodes: [
        { id: '4-1', row: 0, col: 1, type: 'battle', label: '화염 와이번', monsterId: 'WYVERN', next: ['4-2a', '4-2b'] },
        { id: '4-2a', row: 1, col: 0, type: 'fountain', label: '결전의 샘', healPct: 1.0, mpGain: 100, next: ['4-3'] },
        { id: '4-2b', row: 1, col: 2, type: 'shop', label: '최종 대장간', next: ['4-3'] },
        { id: '4-3', row: 2, col: 1, type: 'boss', label: '크림슨 드래곤', monsterId: 'CRIMSON_DRAGON', next: [] },
      ],
    },
  ];

  function getWeaponById(id) {
    return WEAPONS.find((w) => w.id === id) || WEAPONS[0];
  }

  function getShieldById(id) {
    return SHIELDS.find((s) => s.id === id) || SHIELDS[0];
  }

  function getMonsterById(id) {
    return MONSTERS[id] || MONSTERS.SLIME;
  }

  const DataAPI = {
    PHASES,
    PLAYER_BASE_MAX_HP,
    PLAYER_MAX_HP: PLAYER_BASE_MAX_HP,
    PLAYER_MAX_MP,
    MAX_EQUIPPED_WEAPONS,
    STATUS_TICK_DAMAGE,
    SHOP_INN_COST,
    SHOP_HP_UP_COST,
    SHOP_HP_UP_AMOUNT,
    HAND_MP_GAIN,
    HAND_COIN_GAIN,
    MAGIC_SPELLS,
    WEAPONS,
    SHIELDS,
    MONSTERS,
    DUNGEON_FLOORS,
    getWeaponById,
    getShieldById,
    getMonsterById,
    getWeaponLineDamage,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = DataAPI;
  } else {
    root.SNP = root.SNP || {};
    root.SNP.Data = DataAPI;
  }
})(typeof window !== 'undefined' ? window : globalThis);
