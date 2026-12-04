import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import {
  Client,
  ContainerBuilder,
  MessageFlags,
  PermissionsBitField,
  TextDisplayBuilder,
  type Guild,
  type Message,
} from 'discord.js';
import { CHEST_EMOJIS, KEY_DEFINITIONS } from './chests.js';
import { isSupersededLocally } from './leadership.js';
import {
  BOT_OWNER_ID,
  LEGACY_FRUITS_CATALOG,
  getFruitEmoji,
} from './stockReminder.js';
import { KING_LEGACY_ITEMS, SK_FIN_EMOJI } from './values.js';

const MAX_DISCORD_EMOJI_BYTES = 256 * 1024;
const MONEY_EMOJI = '<:money:1574942498298527754>';
const UPLOAD_SPACING_MS = 450;

export interface EmojiCandidate {
  name: string;
  sourceUrl?: string;
  localFruitId?: string;
}

const WIKI_MISSING_ICONS: ReadonlyArray<{ name: string; url: string }> = [
  {
    name: 'aqua_gem',
    url: 'https://static.wikia.nocookie.net/king-piece/images/e/e4/Aqua_gem_1.png/revision/latest/scale-to-width-down/128',
  },
  {
    name: 'twilights_orb',
    url: 'https://static.wikia.nocookie.net/king-piece/images/7/79/Twilight%60s_Orb.png/revision/latest/scale-to-width-down/128',
  },
  {
    name: 'disillusion_stone',
    url: 'https://static.wikia.nocookie.net/king-piece/images/e/e3/Disillusion_Stone.png/revision/latest/scale-to-width-down/128',
  },
  {
    name: 'glacier_stone',
    url: 'https://static.wikia.nocookie.net/king-piece/images/3/39/Glacier_Stone.png/revision/latest/scale-to-width-down/128',
  },
  {
    name: 'blaze_stone',
    url: 'https://static.wikia.nocookie.net/king-piece/images/1/15/Blaze_Stone.png/revision/latest/scale-to-width-down/128',
  },
  {
    name: 'abyss_stone',
    url: 'https://static.wikia.nocookie.net/king-piece/images/2/27/Abyss_Stone.png/revision/latest/scale-to-width-down/128',
  },
  {
    name: 'tempestas_stone',
    url: 'https://static.wikia.nocookie.net/king-piece/images/0/03/Tempeastas_Stone.png/revision/latest/scale-to-width-down/128',
  },
  {
    name: 'bloodthirsty_stone',
    url: 'https://static.wikia.nocookie.net/king-piece/images/7/75/Bloodthirsty_Stone.png/revision/latest/scale-to-width-down/128',
  },
  {
    name: 'gale_stone',
    url: 'https://static.wikia.nocookie.net/king-piece/images/e/e7/Gale_Stone.png/revision/latest/scale-to-width-down/128',
  },
  {
    name: 'poison_stone',
    url: 'https://static.wikia.nocookie.net/king-piece/images/a/a3/Poison_stone_crafted.png/revision/latest/scale-to-width-down/128',
  },
  {
    name: 'legacy_pose',
    url: 'https://static.wikia.nocookie.net/king-piece/images/7/71/Legacy_Pose.png/revision/latest/scale-to-width-down/128',
  },
  {
    name: 'fruit_storage',
    url: 'https://static.wikia.nocookie.net/king-piece/images/2/27/Fruit_Bag.png/revision/latest/scale-to-width-down/128',
  },
  {
    name: 'coffin_boat',
    url: 'https://static.wikia.nocookie.net/king-piece/images/6/68/Coffin_boat.png/revision/latest/scale-to-width-down/128',
  },
];

let activeSyncPromise: Promise<EmojiSyncResult> | null = null;
let deferredRetryTimer: NodeJS.Timeout | null = null;

export interface EmojiSyncResult {
  guildName: string | null;
  uploaded: number;
  alreadyPresent: number;
  failed: number;
  skippedNoSpace: number;
  totalTarget: number;
  staticUsed: number;
  staticLimit: number;
  rateLimitedWaitMs?: number;
}

function getGuildStaticEmojiLimit(guild: Guild): number {
  switch (guild.premiumTier) {
    case 3:
      return 250;
    case 2:
      return 150;
    case 1:
      return 100;
    default:
      return 50;
  }
}

function sanitizeEmojiName(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_]/g, '_').replace(/^_+|_+$/g, '');
  const trimmed = cleaned.slice(0, 32);
  return trimmed.length >= 2 ? trimmed : `kl_${trimmed || 'icon'}`;
}

function parseCustomEmojiTag(
  tag: string,
): { animated: boolean; name: string; id: string } | null {
  const match = tag.trim().match(/^<(a?):([a-zA-Z0-9_]+):(\d+)>$/);
  if (!match) return null;
  return {
    animated: match[1] === 'a',
    name: match[2],
    id: match[3],
  };
}

function resolveLocalFruitAssetPath(fruitId: string): string | null {
  const candidates = [
    path.resolve(process.cwd(), 'src/bot/assets/fruits', `${fruitId}.png`),
    path.resolve(
      path.dirname(fileURLToPath(import.meta.url)),
      'assets/fruits',
      `${fruitId}.png`,
    ),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

export function collectRelevantKingLegacyEmojis(): EmojiCandidate[] {
  const byNameLower = new Map<string, EmojiCandidate>();

  const register = (candidate: EmojiCandidate) => {
    const safeName = sanitizeEmojiName(candidate.name);
    const key = safeName.toLowerCase();
    if (!byNameLower.has(key)) {
      byNameLower.set(key, { ...candidate, name: safeName });
    }
  };

  // 1. Keys & Chests
  for (const keyDef of KEY_DEFINITIONS) {
    const parsed = parseCustomEmojiTag(keyDef.emoji);
    if (parsed) {
      register({
        name: `${keyDef.id}_key`,
        sourceUrl: `https://cdn.discordapp.com/emojis/${parsed.id}.png?size=128`,
      });
    }
  }
  for (const [tier, emojiTag] of Object.entries(CHEST_EMOJIS)) {
    const parsed = parseCustomEmojiTag(emojiTag);
    if (parsed) {
      register({
        name: `${tier}_chest`,
        sourceUrl: `https://cdn.discordapp.com/emojis/${parsed.id}.png?size=128`,
      });
    }
  }

  // 2. Beli & Sea King Fin currency icons
  const skFinParsed = parseCustomEmojiTag(SK_FIN_EMOJI);
  if (skFinParsed) {
    register({
      name: skFinParsed.name,
      sourceUrl: `https://cdn.discordapp.com/emojis/${skFinParsed.id}.png?size=128`,
    });
  }
  const moneyParsed = parseCustomEmojiTag(MONEY_EMOJI);
  if (moneyParsed) {
    register({
      name: 'beli_money',
      sourceUrl: `https://cdn.discordapp.com/emojis/${moneyParsed.id}.png?size=128`,
    });
  }

  // 3. All Fruits (values.ts + stockReminder/local PNGs)
  for (const fruit of LEGACY_FRUITS_CATALOG) {
    const emojiTag = getFruitEmoji(fruit);
    const parsed = emojiTag ? parseCustomEmojiTag(emojiTag) : null;
    const localPath = resolveLocalFruitAssetPath(fruit.id);
    if (parsed) {
      register({
        name: parsed.name,
        localFruitId: localPath ? fruit.id : undefined,
        sourceUrl: `https://cdn.discordapp.com/emojis/${parsed.id}.png?size=128`,
      });
    } else if (localPath) {
      register({
        name: `fruit_${fruit.id}`,
        localFruitId: fruit.id,
      });
    }
  }

  // 4. All King Legacy items (fruits, swords, accessories, materials) with custom emojis
  for (const item of KING_LEGACY_ITEMS) {
    if (!item.emoji) continue;
    const parsed = parseCustomEmojiTag(item.emoji);
    if (!parsed) continue;
    register({
      name: parsed.name,
      sourceUrl: `https://cdn.discordapp.com/emojis/${parsed.id}.png?size=128`,
    });
  }

  // 5. Missing official King Legacy Wiki item/stone/gamepass icons
  for (const wikiIcon of WIKI_MISSING_ICONS) {
    register({
      name: wikiIcon.name,
      sourceUrl: wikiIcon.url,
    });
  }

  return [...byNameLower.values()];
}

function isPngBuffer(buf: Buffer): boolean {
  return (
    buf.length >= 8 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47
  );
}

async function normalizeToPngEmojiBuffer(raw: Buffer): Promise<Buffer> {
  if (isPngBuffer(raw) && raw.length <= MAX_DISCORD_EMOJI_BYTES) {
    return raw;
  }

  const img = await loadImage(raw);
  let targetSize = 128;

  for (const size of [128, 96, 64]) {
    targetSize = size;
    const scale = Math.min(1, targetSize / Math.max(img.width, img.height, 1));
    const w = Math.max(1, Math.round(img.width * scale));
    const h = Math.max(1, Math.round(img.height * scale));
    const canvas = createCanvas(w, h);
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0, w, h);
    const png = canvas.toBuffer('image/png');
    if (png.length <= MAX_DISCORD_EMOJI_BYTES) {
      return png;
    }
  }

  // Last resort 64px
  const canvas = createCanvas(64, 64);
  const ctx = canvas.getContext('2d');
  ctx.drawImage(img, 0, 0, 64, 64);
  return canvas.toBuffer('image/png');
}

async function loadCandidateBuffer(candidate: EmojiCandidate): Promise<Buffer | null> {
  if (candidate.localFruitId) {
    const localPath = resolveLocalFruitAssetPath(candidate.localFruitId);
    if (localPath) {
      try {
        const raw = fs.readFileSync(localPath);
        return await normalizeToPngEmojiBuffer(raw);
      } catch {
        // Fall through to remote fetch if available
      }
    }
  }

  if (!candidate.sourceUrl) return null;

  const res = await fetch(candidate.sourceUrl);
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} fetching ${candidate.sourceUrl}`);
  }
  const raw = Buffer.from(await res.arrayBuffer());
  return await normalizeToPngEmojiBuffer(raw);
}

export function findSkypieaGuild(client: Client): Guild | undefined {
  const guilds = [...client.guilds.cache.values()];
  return (
    guilds.find(
      (g) =>
        g.name.toLowerCase().includes('skypiea') &&
        g.name.toLowerCase().includes('trading'),
    ) ?? guilds.find((g) => g.name.toLowerCase().includes('skypiea'))
  );
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function syncSkypieaGuildEmojis(
  client: Client,
): Promise<EmojiSyncResult> {
  if (activeSyncPromise) return activeSyncPromise;

  activeSyncPromise = (async (): Promise<EmojiSyncResult> => {
    const candidates = collectRelevantKingLegacyEmojis();
    const skypiea = findSkypieaGuild(client);

    if (!skypiea) {
      return {
        guildName: null,
        uploaded: 0,
        alreadyPresent: 0,
        failed: 0,
        skippedNoSpace: 0,
        totalTarget: candidates.length,
        staticUsed: 0,
        staticLimit: 0,
      };
    }

    const me =
      skypiea.members.me ?? (await skypiea.members.fetchMe().catch(() => null));
    const canManage =
      me?.permissions.has(PermissionsBitField.Flags.ManageGuildExpressions) ??
      false;

    const existing = await skypiea.emojis.fetch();
    const existingNames = new Set(
      [...existing.values()]
        .map((e) => e.name?.toLowerCase())
        .filter((n): n is string => Boolean(n)),
    );

    const staticLimit = getGuildStaticEmojiLimit(skypiea);
    let staticUsed = existing.filter((e) => !e.animated).size;

    const missing = candidates.filter(
      (c) => !existingNames.has(c.name.toLowerCase()),
    );
    const alreadyPresent = candidates.length - missing.length;

    if (!canManage) {
      console.warn(
        `[EmojiSync] Missing ManageGuildExpressions permission in "${skypiea.name}".`,
      );
      return {
        guildName: skypiea.name,
        uploaded: 0,
        alreadyPresent,
        failed: missing.length,
        skippedNoSpace: 0,
        totalTarget: candidates.length,
        staticUsed,
        staticLimit,
      };
    }

    if (missing.length === 0) {
      console.log(
        `[EmojiSync] All ${candidates.length} King Legacy emojis are already present in "${skypiea.name}" (${staticUsed}/${staticLimit} static used).`,
      );
      return {
        guildName: skypiea.name,
        uploaded: 0,
        alreadyPresent,
        failed: 0,
        skippedNoSpace: 0,
        totalTarget: candidates.length,
        staticUsed,
        staticLimit,
      };
    }

    console.log(
      `[EmojiSync] Syncing ${missing.length} missing King Legacy emojis to "${skypiea.name}" (${staticUsed}/${staticLimit} static used)...`,
    );

    let uploaded = 0;
    let failed = 0;
    let skippedNoSpace = 0;
    let rateLimitedWaitMs: number | undefined;

    for (let i = 0; i < missing.length; i += 1) {
      if (isSupersededLocally()) break;
      if (staticUsed >= staticLimit) {
        skippedNoSpace = missing.length - i;
        break;
      }

      const candidate = missing[i];
      try {
        const pngBuffer = await loadCandidateBuffer(candidate);
        if (!pngBuffer) {
          failed += 1;
          continue;
        }

        await skypiea.emojis.create({
          attachment: pngBuffer,
          name: candidate.name,
          reason: 'Upload King Legacy emojis/icons',
        });

        existingNames.add(candidate.name.toLowerCase());
        staticUsed += 1;
        uploaded += 1;

        if (uploaded % 25 === 0) {
          console.log(
            `[EmojiSync] Progress: uploaded ${uploaded}/${missing.length} to "${skypiea.name}" (${staticUsed}/${staticLimit} static used).`,
          );
        }

        await sleep(UPLOAD_SPACING_MS);
      } catch (err) {
        const status = (err as { status?: number })?.status;
        const code = (err as { code?: number })?.code;
        const retryAfterMs =
          (err as { retryAfter?: number })?.retryAfter ??
          (err as { timeToReset?: number })?.timeToReset;

        // Maximum number of emojis reached (30008)
        if (code === 30008) {
          skippedNoSpace = missing.length - i;
          console.warn(
            `[EmojiSync] Server emoji limit reached (${staticUsed}/${staticLimit}).`,
          );
          break;
        }

        // Long Discord rate limit -> schedule continuation without hanging
        if (status === 429 || (typeof retryAfterMs === 'number' && retryAfterMs > 0)) {
          const waitMs = Math.max(5_000, Math.min(retryAfterMs ?? 60_000, 65 * 60_000));
          rateLimitedWaitMs = waitMs;
          console.warn(
            `[EmojiSync] Rate limited after ${uploaded} upload(s); scheduling remaining ${missing.length - i} in ${Math.ceil(waitMs / 1000)}s.`,
          );
          if (!deferredRetryTimer && !isSupersededLocally()) {
            deferredRetryTimer = setTimeout(() => {
              deferredRetryTimer = null;
              if (!isSupersededLocally()) {
                void syncSkypieaGuildEmojis(client);
              }
            }, waitMs + 2000);
          }
          break;
        }

        failed += 1;
        console.warn(
          `[EmojiSync] Failed uploading "${candidate.name}":`,
          err instanceof Error ? err.message : String(err),
        );
      }
    }

    console.log(
      `[EmojiSync] Finished batch for "${skypiea.name}": uploaded=${uploaded}, alreadyPresent=${alreadyPresent}, failed=${failed}, skippedNoSpace=${skippedNoSpace}, static=${staticUsed}/${staticLimit}.`,
    );

    return {
      guildName: skypiea.name,
      uploaded,
      alreadyPresent,
      failed,
      skippedNoSpace,
      totalTarget: candidates.length,
      staticUsed,
      staticLimit,
      rateLimitedWaitMs,
    };
  })().finally(() => {
    activeSyncPromise = null;
  });

  return activeSyncPromise;
}

export async function handleUploadEmojisPrefixMessage(
  message: Message,
): Promise<boolean> {
  if (!message.author || message.author.bot) return false;
  if (message.author.id !== BOT_OWNER_ID) return false;

  const trimmed = message.content.trim().toLowerCase();
  if (trimmed !== 'kluploademojis') return false;
  if (isSupersededLocally()) return false;

  const result = await syncSkypieaGuildEmojis(message.client);
  const lines = result.guildName
    ? [
        `### Skypiea King Legacy Emoji Sync`,
        `**Server:** ${result.guildName}`,
        `**Uploaded now:** ${result.uploaded}`,
        `**Already present:** ${result.alreadyPresent}`,
        `**Failed:** ${result.failed}`,
        `**Slots used:** ${result.staticUsed}/${result.staticLimit}`,
        ...(result.rateLimitedWaitMs
          ? [
              `-# Hit Discord rate limit; auto-resuming in ${Math.ceil(result.rateLimitedWaitMs / 1000)}s.`,
            ]
          : []),
      ]
    : ['### Skypiea King Legacy Emoji Sync', 'Target server was not found.'];

  const container = new ContainerBuilder().addTextDisplayComponents(
    new TextDisplayBuilder().setContent(lines.join('\n')),
  );

  await message
    .reply({
      flags: MessageFlags.IsComponentsV2,
      components: [container],
      allowedMentions: { parse: [], repliedUser: false },
    })
    .catch(() => null);

  return true;
}
