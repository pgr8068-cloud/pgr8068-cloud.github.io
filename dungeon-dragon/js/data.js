/**
 * 소드 앤 포커 (클래식 던전 에디션 — 100% 오리지널 리소스 & 데이터)
 * - 마을(상점·여관·장비/마법 세팅) ↔ 던전(B1F~B5F 순차 몬스터 + 층 보스)
 * - MP 삭제 -> 전투당 사용 횟수 제한 마법 시스템 (최대 2종 장착)
 * - 무기별 10족보 고유 피해표 (최대 3종 휴대, 2장 미리보기 중 실시간 스왑)
 */
(function (root) {
  'use strict';

  const PHASES = Object.freeze({
    TITLE: 'TITLE',
    TOWN: 'TOWN',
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
  const MAX_EQUIPPED_WEAPONS = 3;
  const MAX_EQUIPPED_SPELLS = 2;
  const INN_REST_COST = 15;
  const HP_UP_COST = 50;
  const HP_UP_AMOUNT = 20;
  const STATUS_TICK_DAMAGE = 6;

  /**
   * 전투당 사용 횟수 제한 마법 (MP 없음)
   */
  const SPELLS = [
    {
      id: 'REDRAW',
      nameKo: '손패 교체',
      shortKo: '뽑기',
      icon: '🔄',
      price: 0,
      starter: true,
      usesPerBattle: 2,
      desc: '손패 4장을 모두 새 카드로 교체합니다. (전투당 2회)',
    },
    {
      id: 'HEAL',
      nameKo: '치유',
      shortKo: '치유',
      icon: '💚',
      price: 0,
      starter: true,
      usesPerBattle: 2,
      healAmount: 30,
      desc: '체력 +30 회복 및 독·화상 해제 (전투당 2회)',
    },
    {
      id: 'SWAP_BOARD',
      nameKo: '보드 교체',
      shortKo: '교체',
      icon: '🔀',
      price: 45,
      starter: false,
      usesPerBattle: 2,
      desc: '보드 위의 카드 2장 위치를 서로 맞바꿉니다. (전투당 2회)',
    },
    {
      id: 'POISON_MIST',
      nameKo: '맹독 안개',
      shortKo: '맹독',
      icon: '☠️',
      price: 60,
      starter: false,
      usesPerBattle: 2,
      damage: 10,
      poisonTurns: 3,
      desc: '고정 피해 10 + 적에게 3턴 독 부여 (전투당 2회)',
    },
    {
      id: 'LIGHTNING',
      nameKo: '번개 낙하',
      shortKo: '번개',
      icon: '⚡',
      price: 85,
      starter: false,
      usesPerBattle: 1,
      damage: 28,
      stunTurns: 1,
      desc: '방어 무시 고정 피해 28 + 적 1턴 기절 (전투당 1회)',
    },
  ];

  const WEAPONS = [
    {
      id: 'BROAD_SWORD',
      nameKo: '브로드소드',
      shortKo: '검',
      icon: '⚔️',
      price: 0,
      starter: true,
      shortTag: '균형형',
      desc: '스트레이트·플러시까지 고르게 강한 기본 검',
      handDamages: {
        HIGH_CARD: 2,
        ONE_PAIR: 6,
        TWO_PAIR: 12,
        THREE_OF_A_KIND: 20,
        STRAIGHT: 32,
        FLUSH: 38,
        FULL_HOUSE: 50,
        FOUR_OF_A_KIND: 74,
        STRAIGHT_FLUSH: 108,
        ROYAL_FLUSH: 145,
      },
      comboBonus: 0,
      lifestealPct: 0,
      inflictStatus: null,
    },
    {
      id: 'HAND_AXE',
      nameKo: '배틀 액스',
      shortKo: '도끼',
      icon: '🪓',
      price: 0,
      starter: true,
      shortTag: '페어·트리플',
      desc: '원페어(10)·투페어(18)·트리플(28)·풀하우스(58) 특화',
      handDamages: {
        HIGH_CARD: 2,
        ONE_PAIR: 10,
        TWO_PAIR: 18,
        THREE_OF_A_KIND: 28,
        STRAIGHT: 24,
        FLUSH: 26,
        FULL_HOUSE: 58,
        FOUR_OF_A_KIND: 84,
        STRAIGHT_FLUSH: 98,
        ROYAL_FLUSH: 128,
      },
      comboBonus: 0,
      lifestealPct: 0,
      inflictStatus: null,
    },
    {
      id: 'POISON_DAGGER',
      nameKo: '포이즌 대거',
      shortKo: '단검',
      icon: '🗡️',
      price: 60,
      starter: false,
      shortTag: '콤보+16 · 독',
      desc: '2줄 이상 콤보 시 추가 피해 +16, 투페어↑ 완성 시 독 2턴',
      handDamages: {
        HIGH_CARD: 3,
        ONE_PAIR: 7,
        TWO_PAIR: 14,
        THREE_OF_A_KIND: 22,
        STRAIGHT: 30,
        FLUSH: 36,
        FULL_HOUSE: 48,
        FOUR_OF_A_KIND: 72,
        STRAIGHT_FLUSH: 112,
        ROYAL_FLUSH: 150,
      },
      comboBonus: 16,
      lifestealPct: 0,
      inflictStatus(ev) {
        return ev.rankLevel >= 2 ? { type: 'poison', turns: 2 } : null;
      },
    },
    {
      id: 'FLUSH_RAPIER',
      nameKo: '실버 레이피어',
      shortKo: '레이피어',
      icon: '🤺',
      price: 85,
      starter: false,
      shortTag: '플러시 특화',
      desc: '스트레이트(40)·플러시(55)·스트레이트 플러시(140) 특화',
      handDamages: {
        HIGH_CARD: 2,
        ONE_PAIR: 6,
        TWO_PAIR: 12,
        THREE_OF_A_KIND: 20,
        STRAIGHT: 40,
        FLUSH: 55,
        FULL_HOUSE: 50,
        FOUR_OF_A_KIND: 76,
        STRAIGHT_FLUSH: 140,
        ROYAL_FLUSH: 185,
      },
      comboBonus: 0,
      lifestealPct: 0,
      inflictStatus: null,
    },
    {
      id: 'MORNING_STAR',
      nameKo: '모닝스타',
      shortKo: '철퇴',
      icon: '🔨',
      price: 115,
      starter: false,
      shortTag: '트리플↑ 기절',
      desc: '트리플(32)·풀하우스(64) 강타, 트리플↑ 완성 시 적 1턴 기절',
      handDamages: {
        HIGH_CARD: 2,
        ONE_PAIR: 8,
        TWO_PAIR: 16,
        THREE_OF_A_KIND: 32,
        STRAIGHT: 28,
        FLUSH: 32,
        FULL_HOUSE: 64,
        FOUR_OF_A_KIND: 94,
        STRAIGHT_FLUSH: 122,
        ROYAL_FLUSH: 165,
      },
      comboBonus: 0,
      lifestealPct: 0,
      inflictStatus(ev) {
        return ev.rankLevel >= 3 ? { type: 'stun', turns: 1 } : null;
      },
    },
    {
      id: 'VAMPIRE_SWORD',
      nameKo: '블러드 소드',
      shortKo: '흡혈검',
      icon: '🩸',
      price: 150,
      starter: false,
      shortTag: '30% 흡혈',
      desc: '높은 전체 족보 피해 + 최종 피해의 30% 체력 흡수',
      handDamages: {
        HIGH_CARD: 3,
        ONE_PAIR: 10,
        TWO_PAIR: 18,
        THREE_OF_A_KIND: 26,
        STRAIGHT: 38,
        FLUSH: 46,
        FULL_HOUSE: 62,
        FOUR_OF_A_KIND: 90,
        STRAIGHT_FLUSH: 132,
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
      price: 210,
      starter: false,
      shortTag: '전설 · 화상 · 콤보+20',
      desc: '전 족보 최강 화력 + 콤보 +20 + 투페어↑ 완성 시 화상 3턴',
      handDamages: {
        HIGH_CARD: 4,
        ONE_PAIR: 12,
        TWO_PAIR: 22,
        THREE_OF_A_KIND: 36,
        STRAIGHT: 50,
        FLUSH: 60,
        FULL_HOUSE: 78,
        FOUR_OF_A_KIND: 112,
        STRAIGHT_FLUSH: 160,
        ROYAL_FLUSH: 220,
      },
      comboBonus: 20,
      lifestealPct: 0.1,
      inflictStatus(ev) {
        return ev.rankLevel >= 2 ? { type: 'burn', turns: 3 } : null;
      },
    },
  ];

  const SHIELDS = [
    {
      id: 'BUCKLER',
      nameKo: '나무 버클러',
      shortKo: '버클러',
      icon: '🪵',
      price: 0,
      starter: true,
      defense: 2,
      highHandBonusDef: 0,
      reflectPct: 0,
      regen: 0,
      immunePoison: false,
      desc: '받는 피해를 2 감소시킵니다.',
    },
    {
      id: 'IRON_SHIELD',
      nameKo: '아이언 실드',
      shortKo: '강철방패',
      icon: '🛡️',
      price: 55,
      starter: false,
      defense: 5,
      highHandBonusDef: 3,
      reflectPct: 0,
      regen: 0,
      immunePoison: false,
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
      desc: '방어 4(강공 +2) 및 독 상태이상 완전 면역',
    },
    {
      id: 'MIRROR_SHIELD',
      nameKo: '미러 실드',
      shortKo: '거울방패',
      icon: '🪞',
      price: 120,
      starter: false,
      defense: 5,
      highHandBonusDef: 3,
      reflectPct: 0.4,
      regen: 0,
      immunePoison: false,
      desc: '방어 5, 피격 시 원래 피해의 40%를 적에게 반사',
    },
    {
      id: 'AEGIS_SHIELD',
      nameKo: '성기사의 이지스',
      shortKo: '이지스',
      icon: '✨',
      price: 170,
      starter: false,
      defense: 7,
      highHandBonusDef: 5,
      reflectPct: 0.25,
      regen: 5,
      immunePoison: true,
      desc: '방어 7(강공 +5), 독 면역, 25% 반사, 매 턴 체력 +5 재생',
    },
  ];

  const MONSTERS = {
    SLIME: {
      id: 'SLIME',
      nameKo: '그린 슬라임',
      maxHp: 60,
      atkMultiplier: 0.65,
      armor: 0,
      goldReward: 22,
      onHitStatus: null,
      svg: `<svg viewBox="0 0 64 64"><defs><radialGradient id="slG" cx="40%" cy="30%" r="65%"><stop offset="0%" stop-color="#6EE7B7"/><stop offset="55%" stop-color="#10B981"/><stop offset="100%" stop-color="#047857"/></radialGradient></defs><ellipse cx="32" cy="55" rx="22" ry="5" fill="rgba(0,0,0,0.35)"/><path d="M10 46 C10 24 20 12 32 12 C44 12 54 24 54 46 C54 53 45 55 32 55 C19 55 10 53 10 46 Z" fill="url(#slG)" stroke="#A7F3D0" stroke-width="2"/><ellipse cx="22" cy="24" rx="5" ry="3" transform="rotate(-25 22 24)" fill="rgba(255,255,255,0.55)"/><circle cx="24" cy="36" r="4" fill="#064E3B"/><circle cx="40" cy="36" r="4" fill="#064E3B"/><circle cx="23" cy="34.7" r="1.4" fill="#FFF"/><circle cx="39" cy="34.7" r="1.4" fill="#FFF"/><path d="M27 44 Q32 48 37 44" fill="none" stroke="#064E3B" stroke-width="2.4" stroke-linecap="round"/></svg>`,
    },
    GOBLIN: {
      id: 'GOBLIN',
      nameKo: '고블린',
      maxHp: 78,
      atkMultiplier: 0.78,
      armor: 1,
      goldReward: 28,
      onHitStatus: null,
      svg: `<svg viewBox="0 0 64 64"><defs><linearGradient id="gbS" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#A3E635"/><stop offset="100%" stop-color="#4D7C0F"/></linearGradient></defs><ellipse cx="32" cy="56" rx="20" ry="4.5" fill="rgba(0,0,0,0.35)"/><path d="M14 26 L4 20 L12 34 Z" fill="url(#gbS)" stroke="#365314" stroke-width="1.8"/><path d="M50 26 L60 20 L52 34 Z" fill="url(#gbS)" stroke="#365314" stroke-width="1.8"/><path d="M16 28 C16 15 23 11 32 11 C41 11 48 15 48 28 L46 46 C46 51 40 54 32 54 C24 54 18 51 18 46 Z" fill="url(#gbS)" stroke="#D9F99D" stroke-width="1.8"/><polygon points="20,30 29,33 21,36" fill="#FDE047"/><polygon points="44,30 35,33 43,36" fill="#FDE047"/><circle cx="24.5" cy="33" r="1.8" fill="#DC2626"/><circle cx="39.5" cy="33" r="1.8" fill="#DC2626"/><path d="M23 44 Q32 49 41 44" fill="none" stroke="#1A2E05" stroke-width="2.5" stroke-linecap="round"/></svg>`,
    },
    GOBLIN_KING: {
      id: 'GOBLIN_KING',
      nameKo: '고블린 킹',
      isBoss: true,
      maxHp: 112,
      atkMultiplier: 0.88,
      armor: 2,
      goldReward: 55,
      onHitStatus: null,
      svg: `<svg viewBox="0 0 64 64"><path d="M18 18 L22 7 L32 14 L42 7 L46 18 Z" fill="#FBBF24" stroke="#92400E" stroke-width="1.6"/><path d="M14 28 L4 22 L12 36 Z" fill="#65A30D"/><path d="M50 28 L60 22 L52 36 Z" fill="#65A30D"/><path d="M15 28 C15 17 22 14 32 14 C42 14 49 17 49 28 L47 48 C47 53 40 56 32 56 C24 56 17 53 17 48 Z" fill="#65A30D" stroke="#FDE68A" stroke-width="2"/><polygon points="20,31 29,34 21,37" fill="#FEF08A"/><polygon points="44,31 35,34 43,37" fill="#FEF08A"/><circle cx="24.5" cy="34" r="2" fill="#B91C1C"/><circle cx="39.5" cy="34" r="2" fill="#B91C1C"/><path d="M22 46 Q32 51 42 46" fill="none" stroke="#1A2E05" stroke-width="2.6"/></svg>`,
    },
    SKELETON: {
      id: 'SKELETON',
      nameKo: '스켈레톤',
      maxHp: 105,
      atkMultiplier: 0.9,
      armor: 2,
      goldReward: 38,
      onHitStatus: null,
      svg: `<svg viewBox="0 0 64 64"><ellipse cx="32" cy="56" rx="18" ry="4" fill="rgba(0,0,0,0.35)"/><path d="M18 28 C18 14 24 10 32 10 C40 10 46 14 46 28 C46 35 42 39 40 42 L40 50 L24 50 L24 42 C22 39 18 35 18 28 Z" fill="#E2E8F0" stroke="#94A3B8" stroke-width="2"/><circle cx="25" cy="28" r="5" fill="#0F172A"/><circle cx="39" cy="28" r="5" fill="#0F172A"/><circle cx="25" cy="28" r="2" fill="#38BDF8"/><circle cx="39" cy="28" r="2" fill="#38BDF8"/><polygon points="32,33 29,39 35,39" fill="#334155"/><line x1="27" y1="44" x2="27" y2="50" stroke="#334155" stroke-width="2"/><line x1="32" y1="44" x2="32" y2="50" stroke="#334155" stroke-width="2"/><line x1="37" y1="44" x2="37" y2="50" stroke="#334155" stroke-width="2"/></svg>`,
    },
    VENOM_SPIDER: {
      id: 'VENOM_SPIDER',
      nameKo: '맹독 거미',
      maxHp: 120,
      atkMultiplier: 0.95,
      armor: 1,
      goldReward: 46,
      onHitStatus: { type: 'poison', turns: 2, chance: 0.6 },
      svg: `<svg viewBox="0 0 64 64"><path d="M16 26 L6 16 M16 34 L4 34 M16 42 L8 52 M48 26 L58 16 M48 34 L60 34 M48 42 L56 52" stroke="#A78BFA" stroke-width="3" stroke-linecap="round"/><ellipse cx="32" cy="34" rx="17" ry="15" fill="#4C1D95" stroke="#C4B5FD" stroke-width="2"/><circle cx="26" cy="31" r="3" fill="#4ADE80"/><circle cx="38" cy="31" r="3" fill="#4ADE80"/><polygon points="27,42 30,48 32,42" fill="#FFF"/><polygon points="32,42 34,48 37,42" fill="#FFF"/></svg>`,
    },
    LICH: {
      id: 'LICH',
      nameKo: '리치 로드',
      isBoss: true,
      maxHp: 165,
      atkMultiplier: 1.05,
      armor: 3,
      goldReward: 85,
      onHitStatus: { type: 'poison', turns: 3, chance: 0.65 },
      svg: `<svg viewBox="0 0 64 64"><path d="M12 24 L32 6 L52 24 L46 54 L18 54 Z" fill="#312E81" stroke="#A5B4FC" stroke-width="2"/><circle cx="32" cy="28" r="11" fill="#E2E8F0"/><circle cx="27" cy="27" r="3" fill="#0F172A"/><circle cx="37" cy="27" r="3" fill="#0F172A"/><circle cx="27" cy="27" r="1.4" fill="#A855F7"/><circle cx="37" cy="27" r="1.4" fill="#A855F7"/><path d="M26 35 L38 35" stroke="#0F172A" stroke-width="2"/></svg>`,
    },
    ORC_WARRIOR: {
      id: 'ORC_WARRIOR',
      nameKo: '오크 전사',
      maxHp: 155,
      atkMultiplier: 1.08,
      armor: 3,
      goldReward: 62,
      onHitStatus: null,
      svg: `<svg viewBox="0 0 64 64"><ellipse cx="32" cy="56" rx="20" ry="4" fill="rgba(0,0,0,0.35)"/><path d="M14 26 C14 14 22 10 32 10 C42 10 50 14 50 26 L48 48 C48 53 41 55 32 55 C23 55 16 53 16 48 Z" fill="#3F6212" stroke="#BEF264" stroke-width="2"/><circle cx="24" cy="29" r="3.5" fill="#EF4444"/><circle cx="40" cy="29" r="3.5" fill="#EF4444"/><path d="M20 44 L44 44" stroke="#1A2E05" stroke-width="3"/><polygon points="22,44 25,36 28,44" fill="#FEF9C3"/><polygon points="36,44 39,36 42,44" fill="#FEF9C3"/></svg>`,
    },
    LAVA_GOLEM: {
      id: 'LAVA_GOLEM',
      nameKo: '용암 골렘',
      maxHp: 185,
      atkMultiplier: 1.12,
      armor: 5,
      goldReward: 78,
      onHitStatus: { type: 'burn', turns: 2, chance: 0.55 },
      svg: `<svg viewBox="0 0 64 64"><polygon points="18,12 46,12 54,28 48,52 16,52 10,28" fill="#475569" stroke="#F97316" stroke-width="2.2"/><path d="M20 20 L30 28 L24 44" fill="none" stroke="#FB923C" stroke-width="2"/><path d="M44 18 L36 30 L42 46" fill="none" stroke="#FB923C" stroke-width="2"/><rect x="20" y="25" width="8" height="4" rx="1" fill="#FDE047"/><rect x="36" y="25" width="8" height="4" rx="1" fill="#FDE047"/><rect x="24" y="40" width="16" height="4" rx="1" fill="#F97316"/></svg>`,
    },
    DARK_KNIGHT: {
      id: 'DARK_KNIGHT',
      nameKo: '다크 나이트',
      isBoss: true,
      maxHp: 235,
      atkMultiplier: 1.2,
      armor: 4,
      goldReward: 120,
      onHitStatus: { type: 'poison', turns: 3, chance: 0.65 },
      svg: `<svg viewBox="0 0 64 64"><path d="M18 14 L10 6 L22 22 Z" fill="#94A3B8"/><path d="M46 14 L54 6 L42 22 Z" fill="#94A3B8"/><path d="M16 24 C16 14 23 10 32 10 C41 10 48 14 48 24 L46 50 L32 56 L18 50 Z" fill="#1E293B" stroke="#818CF8" stroke-width="2"/><path d="M20 30 L44 30 L42 36 L22 36 Z" fill="#020617"/><circle cx="26" cy="33" r="2.2" fill="#F43F5E"/><circle cx="38" cy="33" r="2.2" fill="#F43F5E"/><line x1="32" y1="36" x2="32" y2="52" stroke="#6366F1" stroke-width="2"/></svg>`,
    },
    WYVERN: {
      id: 'WYVERN',
      nameKo: '화염 와이번',
      maxHp: 220,
      atkMultiplier: 1.25,
      armor: 4,
      goldReward: 105,
      onHitStatus: { type: 'burn', turns: 3, chance: 0.65 },
      svg: `<svg viewBox="0 0 64 64"><path d="M4 18 L24 30 L12 44 Z" fill="#EA580C" stroke="#FDBA74" stroke-width="1.5"/><path d="M60 18 L40 30 L52 44 Z" fill="#EA580C" stroke="#FDBA74" stroke-width="1.5"/><path d="M20 18 L32 10 L44 18 L42 46 L32 54 L22 46 Z" fill="#C2410C" stroke="#FED7AA" stroke-width="2"/><circle cx="26" cy="28" r="3" fill="#FEF08A"/><circle cx="38" cy="28" r="3" fill="#FEF08A"/><path d="M25 40 L32 45 L39 40" fill="none" stroke="#FEF08A" stroke-width="2.2"/></svg>`,
    },
    CRIMSON_DRAGON: {
      id: 'CRIMSON_DRAGON',
      nameKo: '크림슨 드래곤',
      isBoss: true,
      maxHp: 310,
      atkMultiplier: 1.35,
      armor: 5,
      goldReward: 300,
      onHitStatus: { type: 'burn', turns: 3, chance: 0.75 },
      svg: `<svg viewBox="0 0 64 64"><defs><linearGradient id="drG" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#F87171"/><stop offset="50%" stop-color="#DC2626"/><stop offset="100%" stop-color="#7F1D1D"/></linearGradient></defs><ellipse cx="32" cy="57" rx="22" ry="4.5" fill="rgba(0,0,0,0.4)"/><path d="M18 18 L9 6 L24 14 Z" fill="#FDE68A" stroke="#92400E" stroke-width="1.5"/><path d="M46 18 L55 6 L40 14 Z" fill="#FDE68A" stroke="#92400E" stroke-width="1.5"/><path d="M12 30 L4 22 L10 42 Z" fill="#991B1B"/><path d="M52 30 L60 22 L54 42 Z" fill="#991B1B"/><path d="M14 26 C14 16 22 12 32 12 C42 12 50 16 50 26 L46 48 C44 53 38 56 32 56 C26 56 20 53 18 48 Z" fill="url(#drG)" stroke="#FCA5A5" stroke-width="1.8"/><polygon points="19,29 29,33 21,36" fill="#FEF08A"/><polygon points="45,29 35,33 43,36" fill="#FEF08A"/><rect x="23.5" y="30.5" width="2" height="5" rx="1" fill="#7F1D1D"/><rect x="38.5" y="30.5" width="2" height="5" rx="1" fill="#7F1D1D"/><path d="M22 45 L27 42 L32 46 L37 42 L42 45" fill="none" stroke="#FEF08A" stroke-width="2.2" stroke-linejoin="round"/></svg>`,
    },
  };

  /**
   * 클래식 던전 층별 순차 전투 구성 (B1F ~ B4F)
   * 일반 몬스터 2체 격파 후 층 보스 등장 -> 보스 격파 시 다음 층 해금
   */
  const DUNGEON_FLOORS = [
    {
      floor: 1,
      code: 'B1F',
      nameKo: '지하 1층 · 고블린 동굴',
      encounters: ['SLIME', 'GOBLIN', 'GOBLIN_KING'],
    },
    {
      floor: 2,
      code: 'B2F',
      nameKo: '지하 2층 · 망자의 지하묘지',
      encounters: ['SKELETON', 'VENOM_SPIDER', 'LICH'],
    },
    {
      floor: 3,
      code: 'B3F',
      nameKo: '지하 3층 · 화염 성채',
      encounters: ['ORC_WARRIOR', 'LAVA_GOLEM', 'DARK_KNIGHT'],
    },
    {
      floor: 4,
      code: 'B4F',
      nameKo: '지하 4층 · 드래곤의 둥지',
      encounters: ['WYVERN', 'CRIMSON_DRAGON'],
    },
  ];

  const HAND_COIN_GAIN = {
    HIGH_CARD: 1,
    ONE_PAIR: 2,
    TWO_PAIR: 4,
    THREE_OF_A_KIND: 6,
    STRAIGHT: 9,
    FLUSH: 12,
    FULL_HOUSE: 16,
    FOUR_OF_A_KIND: 24,
    STRAIGHT_FLUSH: 36,
    ROYAL_FLUSH: 50,
  };

  function getWeaponById(id) {
    return WEAPONS.find((w) => w.id === id) || WEAPONS[0];
  }

  function getShieldById(id) {
    return SHIELDS.find((s) => s.id === id) || SHIELDS[0];
  }

  function getSpellById(id) {
    return SPELLS.find((sp) => sp.id === id) || SPELLS[0];
  }

  function getMonsterById(id) {
    return MONSTERS[id] || MONSTERS.SLIME;
  }

  function getWeaponLineDamage(weapon, evaluation) {
    if (weapon && weapon.handDamages && typeof weapon.handDamages[evaluation.id] === 'number') {
      return weapon.handDamages[evaluation.id];
    }
    return evaluation.baseDamage;
  }

  const DataAPI = {
    PHASES,
    PLAYER_BASE_MAX_HP,
    PLAYER_MAX_HP: PLAYER_BASE_MAX_HP,
    MAX_EQUIPPED_WEAPONS,
    MAX_EQUIPPED_SPELLS,
    INN_REST_COST,
    HP_UP_COST,
    HP_UP_AMOUNT,
    STATUS_TICK_DAMAGE,
    HAND_COIN_GAIN,
    SPELLS,
    WEAPONS,
    SHIELDS,
    MONSTERS,
    DUNGEON_FLOORS,
    getWeaponById,
    getShieldById,
    getSpellById,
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
