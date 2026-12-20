// Canonical dining tasks, distinct from occupation fields and job titles.
// Lifestyle scenarios reference these IDs; membership never selects a task.
export const DINING_JOBS = {
  QUICK_REFUEL: [
    'A quick, good meal',
    '快速吃好',
    'Finish a satisfying meal without delaying the next commitment.',
    'quick lunch fast efficient time work',
  ],
  EVERYDAY_EASE: [
    'An easy everyday meal',
    '省心吃一餐',
    'Find a straightforward meal that reduces cooking and decision effort.',
    'casual easy local everyday neighbourhood',
  ],
  QUIET_CONVERSATION: [
    'Room for conversation',
    '安静聊天',
    'Hear one another comfortably throughout the meal.',
    'quiet conversation chat intimate relaxed',
  ],
  ROMANTIC_CONNECTION: [
    'A little time for two',
    '两人的约会',
    'Connect comfortably with a partner without feeling rushed or overly formal.',
    'date romantic intimate wine',
  ],
  CELEBRATE_OCCASION: [
    'Something to celebrate',
    '值得庆祝',
    'Make the occasion and the person being celebrated feel considered.',
    'celebration birthday occasion special',
  ],
  LIVELY_SOCIALIZING: [
    'A lively catch-up',
    '热闹聚会',
    'Share an energetic social meal with the group.',
    'lively friends bar share fun',
  ],
  FAMILY_COORDINATION: [
    'Everyone at the table',
    '全家一起吃',
    'Let different family members eat comfortably with little coordination friction.',
    'family children kids group',
  ],
  HOST_CONFIDENTLY: [
    'Host with confidence',
    '安心招待',
    'Host guests reliably with clear arrangements and appropriate choices.',
    'business host service booking',
  ],
  SOLO_RECHARGE: [
    'A moment to myself',
    '自在独食',
    'Enjoy a comfortable solo meal and recover energy.',
    'solo counter small relaxed comfort',
  ],
  FOOD_DISCOVERY: [
    'Try a new flavour',
    '探索新风味',
    'Discover distinctive dishes or cooking with evidence of what makes them different.',
    'flavour technique creative authentic signature',
  ],
  SPECIFIC_CRAVING: [
    'Follow a craving',
    '满足口腹之欲',
    'Find the specific dish or flavour requested.',
    // The Job names no food by itself; only the stated dish/flavour or cuisine
    // may retrieve a venue. Generic "dish" text is not a positive meal cue.
    '',
  ],
  DIETARY_COMPATIBILITY: [
    'A meal that fits',
    '满足饮食需求',
    'Meet explicitly declared dietary requirements with reliable information.',
    'dietary vegetarian vegan gluten',
  ],
  WORK_FOCUS: [
    'A place to focus',
    '专心工作',
    'Complete the stated work or study task while dining.',
    'work laptop quiet cafe',
  ],
  LATE_HOT_MEAL: [
    'A late-night meal',
    '深夜热食',
    'Find a suitable hot meal at the requested late hour.',
    'late night hot supper',
  ],
  LOCAL_CULTURE: [
    'A taste of Melbourne',
    '品味当地',
    'Explore local food culture through specific dishes and places.',
    'local tradition neighbourhood Melbourne',
  ],
  VISUAL_EXPERIENCE: [
    'An experience to enjoy',
    '享受氛围',
    'Enjoy the specified visual or participatory dining experience.',
    'design atmosphere view experience',
  ],
};
