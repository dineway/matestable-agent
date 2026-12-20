export type GameMediaObject = { bytes: Uint8Array; mime: string };
export interface GameMediaStorage {
 put(key: string, image: GameMediaObject): Promise<void>;
 get(key: string): Promise<GameMediaObject | null>;
 delete(key: string): Promise<void>;
}

interface R2Bucket {
 put(key: string, value: Uint8Array, options: { httpMetadata: { contentType: string } }): Promise<unknown>;
 get(key: string): Promise<{ size: number; arrayBuffer(): Promise<ArrayBuffer>; httpMetadata?: { contentType?: string } } | null>;
 delete(key: string): Promise<unknown>;
}

export function gameMediaR2Storage(bucket: R2Bucket, options: { maxBytes?: number } = {}): GameMediaStorage {
 return {
  async put(key, image) { await bucket.put(key, image.bytes, { httpMetadata: { contentType: image.mime } }); },
  async get(key) {
   const object = await bucket.get(key);
   if (!object) return null;
   if (object.size > (options.maxBytes ?? 8_000_000)) throw new Error("The saved game image exceeds the supported size.");
   return { bytes: new Uint8Array(await object.arrayBuffer()), mime: object.httpMetadata?.contentType ?? "application/octet-stream" };
  },
  async delete(key) { await bucket.delete(key); },
 };
}
