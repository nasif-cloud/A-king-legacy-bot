import {
  ActionRowBuilder,
  ChatInputCommandInteraction,
  ContainerBuilder,
  MessageFlags,
  SeparatorBuilder,
  SeparatorSpacingSize,
  SlashCommandBuilder,
  StringSelectMenuBuilder,
  StringSelectMenuInteraction,
  StringSelectMenuOptionBuilder,
  TextDisplayBuilder,
  type Message,
  type MessageActionRowComponentBuilder,
} from 'discord.js';
import { isSupersededLocally } from './leadership.js';
import { getMongoDb } from './mongo.js';
import {
  BOT_OWNER_ID,
  getFruitEmoji,
  LEGACY_FRUITS_CATALOG,
  type LegacyFruitEntry,
} from './stockReminder.js';

export type KeyType =
  | 'copper'
  | 'iron'
  | 'gold'
  | 'platinum'
  | 'diamond'
  | 'iridium';

export type ChestTier = 'basic' | 'epic' | 'legendary' | 'mythical';
export type FruitRarity =
  | 'common'
  | 'uncommon'
  | 'rare'
  | 'epic'
  | 'legendary'
  | 'mythical';

export interface KeyDefinition {
  id: KeyType;
  name: string;
  emoji: string;
  waitMs: number;
  totalUnits: number;
  unitMs: number;
  unitSuffix: 'm' | 'h' | 'd';
  // Official King Legacy Wiki odds grouped into the 4 chest tiers (sum = 100)
  chestRates: Record<ChestTier, number>;
  // Exact wiki sub-weights inside Basic (Common / Uncommon / Rare)
  basicSubRates: {
    common: number;
    uncommon: number;
    rare: number;
  };
}

// Progress bar emojis (8 segments total: 1 left + 6 middle + 1 right)
const FULL_BAR_LEFT = '<:fullbarleft:1576321721529671841>';
const FULL_BAR_MID = '<:fullbarmiddle:1576321723542802462>';
const FULL_BAR_RIGHT = '<:fullbarright:1576321725476634796>';
const EMPTY_BAR_LEFT = '<:emptybarleft:1576321759890907208>';
const EMPTY_BAR_MID = '<:emptybarmiddle:1576321761610301580>';
const EMPTY_BAR_RIGHT = '<:emptybarright:1576321763586084964>';
const LOADING_EMOJI = '<a:loading:1573681327096594463>';

export const CHEST_EMOJIS: Record<ChestTier, string> = {
  basic: '<:basic:1576351970027905055>',
  epic: '<:epic:1576352061639884930>',
  legendary: '<:legendary:1576352184747040799>',
  mythical: '<:mythical:1576352306491039944>',
};

const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

// Official King Legacy Wiki key rarity odds (king-legacy.fandom.com/wiki/Gacha)
export const KEY_DEFINITIONS: readonly KeyDefinition[] = [
  {
    id: 'copper',
    name: 'Copper',
    emoji: '<:copper:1576323094207791296>',
    waitMs: 10 * MINUTE_MS,
    totalUnits: 10,
    unitMs: MINUTE_MS,
    unitSuffix: 'm',
    chestRates: { basic: 98.25, epic: 1.5, legendary: 0.2, mythical: 0.05 },
    basicSubRates: { common: 60.25, uncommon: 30, rare: 8 },
  },
  {
    id: 'iron',
    name: 'Iron',
    emoji: '<:iron:1576323456914432090>',
    waitMs: 30 * MINUTE_MS,
    totalUnits: 30,
    unitMs: MINUTE_MS,
    unitSuffix: 'm',
    chestRates: { basic: 95.75, epic: 3.5, legendary: 0.5, mythical: 0.25 },
    basicSubRates: { common: 35.75, uncommon: 45, rare: 15 },
  },
  {
    id: 'gold',
    name: 'Gold',
    emoji: '<:gold:1576323740390662348>',
    waitMs: 2 * HOUR_MS,
    totalUnits: 2,
    unitMs: HOUR_MS,
    unitSuffix: 'h',
    chestRates: { basic: 87.5, epic: 11.0, legendary: 1.0, mythical: 0.5 },
    basicSubRates: { common: 25.5, uncommon: 35, rare: 27 },
  },
  {
    id: 'platinum',
    name: 'Platinum',
    emoji: '<:platinum:1576324060550275152>',
    waitMs: 5 * HOUR_MS,
    totalUnits: 5,
    unitMs: HOUR_MS,
    unitSuffix: 'h',
    chestRates: { basic: 60.0, epic: 37.5, legendary: 1.75, mythical: 0.75 },
    basicSubRates: { common: 5, uncommon: 15, rare: 40 },
  },
  {
    id: 'diamond',
    name: 'Diamond',
    emoji: '<:diamond:1576322558792437950>',
    waitMs: 24 * HOUR_MS,
    totalUnits: 24,
    unitMs: HOUR_MS,
    unitSuffix: 'h',
    chestRates: { basic: 45.0, epic: 45.0, legendary: 8.0, mythical: 2.0 },
    basicSubRates: { common: 2, uncommon: 8, rare: 35 },
  },
  {
    id: 'iridium',
    name: 'Iridium',
    emoji: '<:iridium:1576324480245178369>',
    waitMs: 3 * DAY_MS,
    totalUnits: 3,
    unitMs: DAY_MS,
    unitSuffix: 'd',
    chestRates: { basic: 20.0, epic: 45.0, legendary: 25.0, mythical: 10.0 },
    basicSubRates: { common: 1, uncommon: 4, rare: 15 },
  },
] as const;

export const KEY_BY_ID = new Map<KeyType, KeyDefinition>(
  KEY_DEFINITIONS.map((k) => [k.id, k]),
);

export const NEXT_KEY_BY_ID: Partial<Record<KeyType, KeyType>> = {
  copper: 'iron',
  iron: 'gold',
  gold: 'platinum',
  platinum: 'diamond',
  diamond: 'iridium',
};

const STARTER_COPPER_KEYS = 5;
const STARTER_VERSION = 1;
const COPPER_WAIT_MS = KEY_BY_ID.get('copper')!.waitMs;

const CHEST_LABELS: Record<ChestTier, string> = {
  basic: 'Basic',
  epic: 'Epic',
  legendary: 'Legendary',
  mythical: 'Mythical',
};

const RARITY_LABELS: Record<FruitRarity, string> = {
  common: 'Common',
  uncommon: 'Uncommon',
  rare: 'Rare',
  epic: 'Epic',
  legendary: 'Legendary',
  mythical: 'Mythical',
};

// Partition Legacy Fruits catalog into their exact King Legacy rarity tiers
const FRUIT_RARITY_BY_ID: Record<string, FruitRarity> = {
  // Common
  spin: 'common',
  bomb: 'common',
  spike: 'common',
  // Uncommon
  barrier: 'uncommon',
  paw: 'uncommon',
  telekinesis: 'uncommon',
  love: 'uncommon',
  string: 'uncommon',
  wolf: 'uncommon',
  giraffe: 'uncommon',
  shadow: 'uncommon',
  smoke: 'uncommon',
  // Rare
  buddha: 'rare',
  rubber: 'rare',
  sand: 'rare',
  mammoth: 'rare',
  spinosaurus: 'rare',
  allosaurus: 'rare',
  brachiosaurus: 'rare',
  venom: 'rare',
  gravity: 'rare',
  control: 'rare',
  dark: 'rare',
  leopard: 'rare',
  // Epic
  rumble: 'epic',
  flame: 'epic',
  magma: 'epic',
  light: 'epic',
  gas: 'epic',
  ice: 'epic',
  snow: 'epic',
  quake: 'epic',
  magnet: 'epic',
  gold: 'epic',
  spirit: 'epic',
  // Legendary
  phoenix: 'legendary',
  gate: 'legendary',
  dough: 'legendary',
  dragon: 'legendary',
  toy: 'legendary',
  melody: 'legendary',
  demon: 'legendary',
  tree: 'legendary',
  // Mythical
  pter: 'mythical',
  erebus: 'mythical',
};

const FRUITS_BY_RARITY: Record<FruitRarity, LegacyFruitEntry[]> = {
  common: [],
  uncommon: [],
  rare: [],
  epic: [],
  legendary: [],
  mythical: [],
};

for (const fruit of LEGACY_FRUITS_CATALOG) {
  const rarity = FRUIT_RARITY_BY_ID[fruit.id] ?? 'rare';
  FRUITS_BY_RARITY[rarity].push(fruit);
}

export interface ChestUserDoc {
  _id: string;
  keys: Record<KeyType, number>;
  startedAt: Record<KeyType, number>;
  chestsOpened: Record<ChestTier, number>;
  fruits: Record<string, number>;
  starterVersion?: number;
  createdAt: number;
  updatedAt: number;
}

interface BotFeatureToggleDoc {
  _id: string;
  enabled: boolean;
  updatedAt: number;
}

const USERS_COLLECTION = 'chest_users';
const SETTINGS_COLLECTION = 'bot_settings';
const TOGGLE_DOC_ID = 'chest_feature_toggle';

// In-memory cache & fallback store when MONGODB_URI is unavailable
let featureEnabledCache: boolean | null = null;
const memoryUsers = new Map<string, ChestUserDoc>();

function createDefaultUserDoc(userId: string, nowMs = Date.now()): ChestUserDoc {
  return {
    _id: userId,
    keys: {
      copper: STARTER_COPPER_KEYS,
      iron: 0,
      gold: 0,
      platinum: 0,
      diamond: 0,
      iridium: 0,
    },
    startedAt: {
      // Copper progress starts complete so 1 copper key is immediately claimable
      copper: nowMs - COPPER_WAIT_MS,
      iron: nowMs,
      gold: nowMs,
      platinum: nowMs,
      diamond: nowMs,
      iridium: nowMs,
    },
    chestsOpened: {
      basic: 0,
      epic: 0,
      legendary: 0,
      mythical: 0,
    },
    fruits: {},
    starterVersion: STARTER_VERSION,
    createdAt: nowMs,
    updatedAt: nowMs,
  };
}

export function resetChestSystemForTest(initialToggle = false): void {
  featureEnabledCache = initialToggle;
  memoryUsers.clear();
}

export async function isChestFeatureEnabled(): Promise<boolean> {
  if (featureEnabledCache !== null) return featureEnabledCache;

  const db = await getMongoDb();
  if (!db) {
    // Default is toggled OFF
    featureEnabledCache = false;
    return false;
  }

  try {
    const doc = await db
      .collection<BotFeatureToggleDoc>(SETTINGS_COLLECTION)
      .findOne({ _id: TOGGLE_DOC_ID });
    featureEnabledCache = Boolean(doc?.enabled);
    return featureEnabledCache;
  } catch (error) {
    console.warn('[Chests] Failed to read feature toggle from MongoDB:', error);
    return false;
  }
}

export async function setChestFeatureEnabled(enabled: boolean): Promise<boolean> {
  featureEnabledCache = enabled;
  const db = await getMongoDb();
  if (!db) return enabled;

  try {
    await db.collection<BotFeatureToggleDoc>(SETTINGS_COLLECTION).updateOne(
      { _id: TOGGLE_DOC_ID },
      {
        $set: {
          enabled,
          updatedAt: Date.now(),
        },
      },
      { upsert: true },
    );
  } catch (error) {
    console.error('[Chests] Failed to save feature toggle to MongoDB:', error);
  }

  return enabled;
}

export async function getOrCreateChestUser(
  userId: string,
  nowMs = Date.now(),
): Promise<ChestUserDoc> {
  const db = await getMongoDb();
  if (!db) {
    const existing = memoryUsers.get(userId);
    if (existing) return existing;
    const created = createDefaultUserDoc(userId, nowMs);
    memoryUsers.set(userId, created);
    return created;
  }

  const col = db.collection<ChestUserDoc>(USERS_COLLECTION);
  const res = await col.findOneAndUpdate(
    { _id: userId },
    { $setOnInsert: createDefaultUserDoc(userId, nowMs) },
    { upsert: true, returnDocument: 'after' },
  );

  if (res && res.starterVersion !== STARTER_VERSION) {
    const upgraded = await col.findOneAndUpdate(
      { _id: userId, starterVersion: { $ne: STARTER_VERSION } },
      {
        $inc: { 'keys.copper': STARTER_COPPER_KEYS },
        $min: { 'startedAt.copper': nowMs - COPPER_WAIT_MS },
        $set: { starterVersion: STARTER_VERSION, updatedAt: nowMs },
      },
      { returnDocument: 'after' },
    );
    if (upgraded) return upgraded;
  }

  return res ?? createDefaultUserDoc(userId, nowMs);
}

export async function claimUserKey(
  userId: string,
  target: KeyType | 'all',
  nowMs = Date.now(),
): Promise<{
  user: ChestUserDoc;
  claimedKeys: KeyDefinition[];
}> {
  const user = await getOrCreateChestUser(userId, nowMs);
  const candidates =
    target === 'all'
      ? [...KEY_DEFINITIONS]
      : KEY_BY_ID.has(target)
        ? [KEY_BY_ID.get(target)!]
        : [];

  const readyKeys = candidates.filter((keyDef) => {
    const started = user.startedAt?.[keyDef.id] ?? nowMs;
    return nowMs - started >= keyDef.waitMs;
  });

  if (readyKeys.length === 0) {
    return { user, claimedKeys: [] };
  }

  const db = await getMongoDb();
  if (!db) {
    const claimed: KeyDefinition[] = [];
    for (const keyDef of readyKeys) {
      if (nowMs - (user.startedAt[keyDef.id] ?? nowMs) >= keyDef.waitMs) {
        user.keys[keyDef.id] = (user.keys[keyDef.id] ?? 0) + 1;
        user.startedAt[keyDef.id] = nowMs;
        user.updatedAt = nowMs;
        claimed.push(keyDef);
      }
    }
    memoryUsers.set(userId, user);
    return { user, claimedKeys: claimed };
  }

  const col = db.collection<ChestUserDoc>(USERS_COLLECTION);
  const claimed: KeyDefinition[] = [];
  let latestUser = user;

  // Atomically claim each ready key conditioned on startedAt <= nowMs - waitMs to prevent double-claims
  for (const keyDef of readyKeys) {
    const updated = await col.findOneAndUpdate(
      {
        _id: userId,
        [`startedAt.${keyDef.id}`]: { $lte: nowMs - keyDef.waitMs },
      },
      {
        $inc: { [`keys.${keyDef.id}`]: 1 },
        $set: {
          [`startedAt.${keyDef.id}`]: nowMs,
          updatedAt: nowMs,
        },
      },
      { returnDocument: 'after' },
    );

    if (updated) {
      latestUser = updated;
      claimed.push(keyDef);
    }
  }

  return { user: latestUser, claimedKeys: claimed };
}

export async function consumeUserKeyForOpen(
  userId: string,
  keyType: KeyType,
  chest: ChestTier,
  fruitId: string,
  nowMs = Date.now(),
): Promise<{
  ok: boolean;
  user: ChestUserDoc;
}> {
  const user = await getOrCreateChestUser(userId, nowMs);
  const nextKeyId = NEXT_KEY_BY_ID[keyType];
  const nextKeyDef = nextKeyId ? KEY_BY_ID.get(nextKeyId) : undefined;
  const boostMs = nextKeyDef ? Math.round(nextKeyDef.waitMs * 0.1) : 0;

  const db = await getMongoDb();

  if (!db) {
    if ((user.keys[keyType] ?? 0) < 1) {
      return { ok: false, user };
    }
    user.keys[keyType] -= 1;
    user.chestsOpened[chest] = (user.chestsOpened[chest] ?? 0) + 1;
    user.fruits[fruitId] = (user.fruits[fruitId] ?? 0) + 1;
    if (nextKeyDef && boostMs > 0) {
      user.startedAt[nextKeyDef.id] =
        (user.startedAt[nextKeyDef.id] ?? nowMs) - boostMs;
    }
    user.updatedAt = nowMs;
    memoryUsers.set(userId, user);
    return { ok: true, user };
  }

  const incOps: Record<string, number> = {
    [`keys.${keyType}`]: -1,
    [`chestsOpened.${chest}`]: 1,
    [`fruits.${fruitId}`]: 1,
  };
  if (nextKeyDef && boostMs > 0) {
    incOps[`startedAt.${nextKeyDef.id}`] = -boostMs;
  }

  const col = db.collection<ChestUserDoc>(USERS_COLLECTION);
  const updated = await col.findOneAndUpdate(
    {
      _id: userId,
      [`keys.${keyType}`]: { $gte: 1 },
    },
    {
      $inc: incOps,
      $set: { updatedAt: nowMs },
    },
    { returnDocument: 'after' },
  );

  if (!updated) {
    const latest = await getOrCreateChestUser(userId, nowMs);
    return { ok: false, user: latest };
  }

  return { ok: true, user: updated };
}

export function renderProgressBar(elapsedMs: number, waitMs: number): string {
  const ratio = Math.min(1, Math.max(0, elapsedMs / waitMs));
  const filledSegments = ratio >= 1 ? 8 : Math.min(7, Math.round(ratio * 8));

  let bar = '';
  for (let i = 0; i < 8; i += 1) {
    if (i === 0) {
      bar += filledSegments > 0 ? FULL_BAR_LEFT : EMPTY_BAR_LEFT;
    } else if (i === 7) {
      bar += filledSegments >= 8 ? FULL_BAR_RIGHT : EMPTY_BAR_RIGHT;
    } else {
      bar += i < filledSegments ? FULL_BAR_MID : EMPTY_BAR_MID;
    }
  }
  return bar;
}

function parseEmojiTag(emojiStr: string): { id: string; name: string } | undefined {
  const match = emojiStr.match(/^<a?:([a-zA-Z0-9_]+):(\d+)>$/);
  if (!match) return undefined;
  return { name: match[1], id: match[2] };
}

export function rollChestAndFruit(
  keyDef: KeyDefinition,
  rng: () => number = Math.random,
): {
  chest: ChestTier;
  chestRate: number;
  fruit: LegacyFruitEntry;
  fruitRarity: FruitRarity;
} {
  const roll = rng() * 100;
  const r = keyDef.chestRates;
  let chest: ChestTier = 'basic';

  if (roll < r.mythical) {
    chest = 'mythical';
  } else if (roll < r.mythical + r.legendary) {
    chest = 'legendary';
  } else if (roll < r.mythical + r.legendary + r.epic) {
    chest = 'epic';
  } else {
    chest = 'basic';
  }

  let fruitRarity: FruitRarity;
  if (chest === 'basic') {
    const sub = keyDef.basicSubRates;
    const totalSub = sub.common + sub.uncommon + sub.rare;
    const subRoll = rng() * totalSub;
    if (subRoll < sub.common) {
      fruitRarity = 'common';
    } else if (subRoll < sub.common + sub.uncommon) {
      fruitRarity = 'uncommon';
    } else {
      fruitRarity = 'rare';
    }
  } else {
    fruitRarity = chest;
  }

  const pool = FRUITS_BY_RARITY[fruitRarity];
  const idx = Math.min(pool.length - 1, Math.floor(rng() * pool.length));
  const fruit = pool[idx];

  return {
    chest,
    chestRate: keyDef.chestRates[chest],
    fruit,
    fruitRarity,
  };
}

export function buildProgressPayload(
  user: ChestUserDoc,
  nowMs = Date.now(),
): {
  flags: MessageFlags.IsComponentsV2;
  components: Array<TextDisplayBuilder | ActionRowBuilder<MessageActionRowComponentBuilder>>;
} {
  const textDisplays: TextDisplayBuilder[] = [];
  const readyKeys: KeyDefinition[] = [];

  for (let i = 0; i < KEY_DEFINITIONS.length; i += 1) {
    const keyDef = KEY_DEFINITIONS[i];
    const started = user.startedAt?.[keyDef.id] ?? nowMs;
    const elapsedMs = Math.max(0, nowMs - started);
    const isReady = elapsedMs >= keyDef.waitMs;
    if (isReady) {
      readyKeys.push(keyDef);
    }

    const bar = renderProgressBar(elapsedMs, keyDef.waitMs);
    const currentUnits = Math.min(
      keyDef.totalUnits,
      Math.floor(elapsedMs / keyDef.unitMs),
    );
    const line = `### ${keyDef.emoji} ${bar} [${currentUnits}/${keyDef.totalUnits}${keyDef.unitSuffix}]`;
    textDisplays.push(new TextDisplayBuilder().setContent(line));
  }

  const selectMenu = new StringSelectMenuBuilder()
    .setCustomId(`chest_claim:${user._id}`)
    .setPlaceholder('claim key');

  if (readyKeys.length === 0) {
    selectMenu
      .setDisabled(true)
      .addOptions(
        new StringSelectMenuOptionBuilder()
          .setLabel('No keys ready to claim yet')
          .setValue('none'),
      );
  } else {
    const options: StringSelectMenuOptionBuilder[] = [];
    if (readyKeys.length >= 2) {
      options.push(
        new StringSelectMenuOptionBuilder()
          .setLabel(`Claim All Ready (${readyKeys.length})`)
          .setValue('all'),
      );
    }
    for (const keyDef of readyKeys) {
      const opt = new StringSelectMenuOptionBuilder()
        .setLabel(`${keyDef.name} Key`)
        .setValue(keyDef.id);
      const parsedEmoji = parseEmojiTag(keyDef.emoji);
      if (parsedEmoji) {
        opt.setEmoji(parsedEmoji);
      }
      options.push(opt);
    }
    selectMenu.addOptions(options);
  }

  const row =
    new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
      selectMenu,
    );

  return {
    flags: MessageFlags.IsComponentsV2,
    components: [...textDisplays, row],
  };
}

export type InventoryTab = 'keys' | 'fruits';

const FRUIT_BY_ID = new Map<string, LegacyFruitEntry>(
  LEGACY_FRUITS_CATALOG.map((f) => [f.id, f]),
);

const RARITY_ORDER: Record<FruitRarity, number> = {
  mythical: 6,
  legendary: 5,
  epic: 4,
  rare: 3,
  uncommon: 2,
  common: 1,
};

export function buildInventoryPayload(
  user: ChestUserDoc,
  tab: InventoryTab = 'keys',
  nowMs = Date.now(),
): {
  flags: MessageFlags.IsComponentsV2;
  components: [ContainerBuilder];
  allowedMentions: { parse: never[] };
} {
  let headerText = '';
  let bodyText = '';
  let footerText = '-# Switch views below • Claim keys in /progress • Open with /open';

  if (tab === 'fruits') {
    const ownedFruits = Object.entries(user.fruits ?? {})
      .filter(([, count]) => typeof count === 'number' && count > 0)
      .map(([fruitId, count]) => {
        const fruit = FRUIT_BY_ID.get(fruitId);
        if (!fruit) return null;
        const rarity = FRUIT_RARITY_BY_ID[fruit.id] ?? 'rare';
        return { fruit, rarity, count: Math.floor(count) };
      })
      .filter(
        (
          entry,
        ): entry is { fruit: LegacyFruitEntry; rarity: FruitRarity; count: number } =>
          Boolean(entry),
      )
      .sort(
        (a, b) =>
          RARITY_ORDER[b.rarity] - RARITY_ORDER[a.rarity] ||
          b.count - a.count ||
          a.fruit.name.localeCompare(b.fruit.name),
      );

    const totalFruits = ownedFruits.reduce((sum, e) => sum + e.count, 0);
    headerText = `## Fruit Inventory\n-# <@${user._id}> • **${totalFruits.toLocaleString('en-US')}** ${totalFruits === 1 ? 'fruit' : 'fruits'} (**${ownedFruits.length}** unique)`;

    if (ownedFruits.length === 0) {
      bodyText = '-# No fruits pulled yet. Open chests with /open!';
    } else {
      const lines: string[] = [];
      let chars = 0;
      let shown = 0;
      for (const entry of ownedFruits) {
        const fruitEmoji = getFruitEmoji(entry.fruit);
        const emojiPart = fruitEmoji ? `${fruitEmoji} ` : '';
        const line = `${emojiPart}**${entry.fruit.name}** *(${RARITY_LABELS[entry.rarity]})* • **x${entry.count.toLocaleString('en-US')}**`;
        if (chars + line.length + 1 > 3500) break;
        lines.push(line);
        chars += line.length + 1;
        shown += 1;
      }
      if (shown < ownedFruits.length) {
        lines.push(`-# +${ownedFruits.length - shown} more fruits`);
      }
      bodyText = lines.join('\n');
    }
    footerText = '-# Pull fruits by opening chests with /open';
  } else {
    let totalKeys = 0;
    let readyCount = 0;

    bodyText = KEY_DEFINITIONS.map((keyDef) => {
      const count = user.keys?.[keyDef.id] ?? 0;
      totalKeys += count;
      const elapsed = nowMs - (user.startedAt?.[keyDef.id] ?? nowMs);
      const readyTag = elapsed >= keyDef.waitMs ? ' • *(ready in /progress)*' : '';
      if (elapsed >= keyDef.waitMs) readyCount += 1;
      return `${keyDef.emoji} **${keyDef.name} Key** • **${count.toLocaleString('en-US')}**${readyTag}`;
    }).join('\n');

    const readyNote =
      readyCount > 0 ? ` • **${readyCount}** ready to claim` : '';
    headerText = `## Key Inventory\n-# <@${user._id}> • **${totalKeys.toLocaleString('en-US')}** ${totalKeys === 1 ? 'key' : 'keys'}${readyNote}`;
    footerText = '-# Claim waiting keys in /progress • Open chests with /open';
  }

  const switchMenu = new StringSelectMenuBuilder()
    .setCustomId(`chest_inv:${user._id}`)
    .setPlaceholder(tab === 'fruits' ? 'fruits' : 'keys')
    .addOptions(
      new StringSelectMenuOptionBuilder()
        .setLabel('keys')
        .setValue('keys')
        .setDefault(tab === 'keys'),
      new StringSelectMenuOptionBuilder()
        .setLabel('fruits')
        .setValue('fruits')
        .setDefault(tab === 'fruits'),
    );

  const switchRow =
    new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
      switchMenu,
    );

  const container = new ContainerBuilder()
    .addTextDisplayComponents(new TextDisplayBuilder().setContent(headerText))
    .addSeparatorComponents(
      new SeparatorBuilder()
        .setDivider(true)
        .setSpacing(SeparatorSpacingSize.Small),
    )
    .addTextDisplayComponents(new TextDisplayBuilder().setContent(bodyText))
    .addSeparatorComponents(
      new SeparatorBuilder()
        .setDivider(true)
        .setSpacing(SeparatorSpacingSize.Small),
    )
    .addTextDisplayComponents(new TextDisplayBuilder().setContent(footerText))
    .addActionRowComponents(switchRow);

  return {
    flags: MessageFlags.IsComponentsV2,
    components: [container],
    allowedMentions: { parse: [] },
  };
}

export function buildOpenStage1Payload(): {
  flags: MessageFlags.IsComponentsV2;
  components: [TextDisplayBuilder];
} {
  return {
    flags: MessageFlags.IsComponentsV2,
    components: [
      new TextDisplayBuilder().setContent(`## Opening ${LOADING_EMOJI}`),
    ],
  };
}

export function buildOpenStage2Payload(chest: ChestTier): {
  flags: MessageFlags.IsComponentsV2;
  components: [TextDisplayBuilder];
} {
  const chestEmoji = CHEST_EMOJIS[chest];
  const chestName = CHEST_LABELS[chest];
  return {
    flags: MessageFlags.IsComponentsV2,
    components: [
      new TextDisplayBuilder().setContent(
        `## Opening ${chestEmoji} ${chestName} chest ${LOADING_EMOJI}`,
      ),
    ],
  };
}

export function buildOpenStage3Payload(
  fruit: LegacyFruitEntry,
  fruitRarity: FruitRarity,
): {
  flags: MessageFlags.IsComponentsV2;
  components: [TextDisplayBuilder];
} {
  const fruitEmoji = getFruitEmoji(fruit);
  const fruitEmojiPart = fruitEmoji ? `${fruitEmoji} ` : '';
  const rarityName = RARITY_LABELS[fruitRarity];

  return {
    flags: MessageFlags.IsComponentsV2,
    components: [
      new TextDisplayBuilder().setContent(
        `## ${fruitEmojiPart}${fruit.name}\n-# rarity: ${rarityName}`,
      ),
    ],
  };
}

// Slash command definitions
export const openCommandData = new SlashCommandBuilder()
  .setName('open')
  .setDescription('open chest for fruits')
  .addStringOption((opt) =>
    opt
      .setName('key')
      .setDescription('select which key to open a chest with')
      .setRequired(true)
      .addChoices(
        { name: 'Copper', value: 'copper' },
        { name: 'Iron', value: 'iron' },
        { name: 'Gold', value: 'gold' },
        { name: 'Platinum', value: 'platinum' },
        { name: 'Diamond', value: 'diamond' },
        { name: 'Iridium', value: 'iridium' },
      ),
  );

export const progressCommandData = new SlashCommandBuilder()
  .setName('progress')
  .setDescription('view your key waiting progress and claim ready keys');

export const inventoryCommandData = new SlashCommandBuilder()
  .setName('inventory')
  .setDescription('view your keys and fruits inventory');

async function replyFeatureDisabled(
  interaction: ChatInputCommandInteraction | StringSelectMenuInteraction,
): Promise<void> {
  await interaction.reply({
    content: 'This feature is currently disabled.',
    flags: MessageFlags.Ephemeral,
  });
}

export async function handleProgressCommand(
  interaction: ChatInputCommandInteraction,
): Promise<void> {
  if (featureEnabledCache === false) {
    await replyFeatureDisabled(interaction);
    return;
  }

  await interaction.deferReply();

  if (!(await isChestFeatureEnabled())) {
    await interaction.deleteReply().catch(() => null);
    await interaction.followUp({
      content: 'This feature is currently disabled.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  const nowMs = Date.now();
  const user = await getOrCreateChestUser(interaction.user.id, nowMs);
  await interaction.editReply(buildProgressPayload(user, nowMs));
}

export async function handleClaimKeySelect(
  interaction: StringSelectMenuInteraction,
): Promise<void> {
  const parts = interaction.customId.split(':');
  const ownerId = parts[1];
  if (ownerId && interaction.user.id !== ownerId) {
    await interaction.reply({
      content: 'Run `/progress` to view and claim your own keys.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  const selected = interaction.values[0];
  if (!selected || selected === 'none') {
    await interaction.reply({
      content: 'No keys are ready to claim yet.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  // Acknowledge immediately as ephemeral so Discord never times out while waiting on MongoDB
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  if (!(await isChestFeatureEnabled())) {
    await interaction.editReply({
      content: 'This feature is currently disabled.',
    });
    return;
  }

  const nowMs = Date.now();
  const target = selected === 'all' ? 'all' : (selected as KeyType);
  const { user, claimedKeys } = await claimUserKey(
    interaction.user.id,
    target,
    nowMs,
  );

  // Refresh the /progress message bars & dropdown
  await interaction.message
    .edit(buildProgressPayload(user, nowMs))
    .catch(() => null);

  if (claimedKeys.length === 0) {
    await interaction.editReply({
      content: 'That key is not ready to claim yet.',
    });
    return;
  }

  const summary = claimedKeys
    .map((k) => `${k.emoji} **${k.name} Key**`)
    .join(', ');
  await interaction.editReply({
    content: `Claimed ${summary}! Progress reset.`,
  });
}

export async function handleInventoryCommand(
  interaction: ChatInputCommandInteraction,
): Promise<void> {
  if (featureEnabledCache === false) {
    await replyFeatureDisabled(interaction);
    return;
  }

  await interaction.deferReply();

  if (!(await isChestFeatureEnabled())) {
    await interaction.deleteReply().catch(() => null);
    await interaction.followUp({
      content: 'This feature is currently disabled.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  const nowMs = Date.now();
  const user = await getOrCreateChestUser(interaction.user.id, nowMs);
  await interaction.editReply(buildInventoryPayload(user, 'keys', nowMs));
}

export async function handleInventorySelect(
  interaction: StringSelectMenuInteraction,
): Promise<void> {
  const parts = interaction.customId.split(':');
  const ownerId = parts[1];
  if (ownerId && interaction.user.id !== ownerId) {
    await interaction.reply({
      content: 'Run `/inventory` to view your own inventory.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  // Acknowledge component update immediately (<50ms) before querying MongoDB
  await interaction.deferUpdate();

  if (!(await isChestFeatureEnabled())) {
    await interaction.followUp({
      content: 'This feature is currently disabled.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  const selected = interaction.values[0];
  const tab: InventoryTab = selected === 'fruits' ? 'fruits' : 'keys';
  const nowMs = Date.now();
  const user = await getOrCreateChestUser(interaction.user.id, nowMs);
  await interaction.editReply(buildInventoryPayload(user, tab, nowMs));
}

function waitRandomRevealDelay(): Promise<void> {
  const ms = 2000 + Math.floor(Math.random() * 3001);
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function handleOpenCommand(
  interaction: ChatInputCommandInteraction,
  delayFn: () => Promise<void> = waitRandomRevealDelay,
): Promise<void> {
  if (featureEnabledCache === false) {
    await replyFeatureDisabled(interaction);
    return;
  }

  const rawKey = interaction.options.getString('key', true) as KeyType;
  const keyDef = KEY_BY_ID.get(rawKey);
  if (!keyDef) {
    await interaction.reply({
      content: 'Invalid key type.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  await interaction.deferReply();

  if (!(await isChestFeatureEnabled())) {
    await interaction.deleteReply().catch(() => null);
    await interaction.followUp({
      content: 'This feature is currently disabled.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  const rolled = rollChestAndFruit(keyDef);
  const { ok } = await consumeUserKeyForOpen(
    interaction.user.id,
    keyDef.id,
    rolled.chest,
    rolled.fruit.id,
  );

  if (!ok) {
    await interaction.deleteReply().catch(() => null);
    await interaction.followUp({
      content: `You don't have any ${keyDef.emoji} **${keyDef.name} Key**! Claim keys in \`/progress\`.`,
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  // Stage 1: revealing chest
  await interaction.editReply(buildOpenStage1Payload());
  await delayFn();

  // Stage 2: revealing chest rarity
  await interaction.editReply(buildOpenStage2Payload(rolled.chest));
  await delayFn();

  // Stage 3: revealing pulled fruit
  await interaction.editReply(
    buildOpenStage3Payload(rolled.fruit, rolled.fruitRarity),
  );
}

export async function handleTogglePrefixMessage(message: Message): Promise<boolean> {
  if (!message.author || message.author.bot) return false;
  if (message.author.id !== BOT_OWNER_ID) return false;

  const trimmed = message.content.trim();
  const match = /^kltoggle(?:\s+(on|off|status))?$/i.exec(trimmed);
  if (!match) return false;

  if (isSupersededLocally()) return false;

  const arg = match[1]?.toLowerCase();
  const current = await isChestFeatureEnabled();
  const next =
    arg === 'status'
      ? current
      : arg === 'on'
        ? true
        : arg === 'off'
          ? false
          : !current;

  if (arg !== 'status') {
    await setChestFeatureEnabled(next);
  }

  const statusText = next ? '**ON**' : '**OFF**';
  const container = new ContainerBuilder().addTextDisplayComponents(
    new TextDisplayBuilder().setContent(
      `### Keys & Chests Feature\nStatus: ${statusText}`,
    ),
  );

  const payload = {
    flags: MessageFlags.IsComponentsV2 as const,
    components: [container] as [ContainerBuilder],
    allowedMentions: { parse: [] as never[], repliedUser: false as const },
  };

  try {
    await message.reply(payload);
    return true;
  } catch {
    if ('send' in message.channel && typeof message.channel.send === 'function') {
      await message.channel.send(payload).catch(() => null);
      return true;
    }
    return false;
  }
}
