import { Db, MongoClient } from 'mongodb';

let client: MongoClient | null = null;
let dbInstance: Db | null = null;
let connectPromise: Promise<Db | null> | null = null;
let retryBlockedUntil = 0;
let warnLogged = false;

export function getMongoUri(): string {
  const candidates = [
    process.env.MONGODB_URI,
    process.env.MONGO_URI,
    process.env.MONGO_URL,
    process.env.MONGODB_URL,
    process.env.MONGODB_URI_SECRET,
    process.env.MONGO_PUBLIC_URL,
    process.env.MONGODB_PUBLIC_URL,
  ];
  for (const val of candidates) {
    if (val?.trim()) return val.trim();
  }

  const databaseUrl = process.env.DATABASE_URL?.trim();
  if (databaseUrl && /^mongodb(\+srv)?:\/\//i.test(databaseUrl)) {
    return databaseUrl;
  }

  return '';
}

export function isMongoConfigured(): boolean {
  return Boolean(getMongoUri());
}

function resolveDbNameFromUri(uri: string): string {
  const explicit = process.env.MONGODB_DB_NAME?.trim();
  if (explicit) return explicit;

  try {
    const parsed = new URL(uri);
    const pathName = parsed.pathname.replace(/^\/+/, '').trim();
    if (pathName) return pathName;
  } catch {
    // Ignore malformed URI path and use default database name
  }

  return 'king_legacy_bot';
}

export async function getMongoDb(): Promise<Db | null> {
  if (dbInstance) return dbInstance;
  if (Date.now() < retryBlockedUntil) return null;
  if (connectPromise) return connectPromise;

  const uri = getMongoUri();
  if (!uri) {
    if (!warnLogged) {
      warnLogged = true;
      console.warn(
        '[MongoDB] MONGODB_URI is not set; chest/key persistence will stay in-memory only.',
      );
    }
    return null;
  }

  connectPromise = (async () => {
    try {
      const mongoClient = new MongoClient(uri, {
        serverSelectionTimeoutMS: 3500,
        connectTimeoutMS: 3500,
        maxPoolSize: 10,
      });
      await mongoClient.connect();
      const dbName = resolveDbNameFromUri(uri);
      const db = mongoClient.db(dbName);
      client = mongoClient;
      dbInstance = db;
      retryBlockedUntil = 0;
      console.log(`[MongoDB] Connected to database "${dbName}".`);
      return db;
    } catch (error) {
      console.error('[MongoDB] Connection failed:', error);
      retryBlockedUntil = Date.now() + 20_000;
      return null;
    } finally {
      connectPromise = null;
    }
  })();

  return connectPromise;
}

export async function closeMongo(): Promise<void> {
  if (client) {
    await client.close().catch(() => null);
  }
  client = null;
  dbInstance = null;
  connectPromise = null;
  retryBlockedUntil = 0;
}
