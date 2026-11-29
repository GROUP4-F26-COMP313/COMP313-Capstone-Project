import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
export interface RecordingStorage {
  put(key: string, body: Buffer): Promise<void>;
  remove(key: string): Promise<void>;
  playbackUrl(key: string, seconds: number, download: boolean): Promise<string>;
}
export function createS3RecordingStorage(bucket: string, region: string): RecordingStorage & {
  get(key: string): Promise<Buffer>;
} {
  const client = new S3Client({ region }); // Standard server-side AWS credential chain.
  return {
    async put(Key, Body) {
      await client.send(new PutObjectCommand({ Bucket: bucket, Key, Body, ContentType: 'video/webm', ServerSideEncryption: 'AES256', IfNoneMatch: '*' }));
    },
    async remove(Key) { await client.send(new DeleteObjectCommand({ Bucket: bucket, Key })); },
    async get(Key) {
      const result = await client.send(new GetObjectCommand({ Bucket: bucket, Key }));
      const bytes = await result.Body?.transformToByteArray();
      if (!bytes) throw new Error("The retained recording could not be read.");
      return Buffer.from(bytes);
    },
    async playbackUrl(Key, seconds, download) {
      return getSignedUrl(client, new GetObjectCommand({ Bucket: bucket, Key, ResponseContentType: 'video/webm', ResponseContentDisposition: `${download ? 'attachment' : 'inline'}; filename="evidence.webm"` }), { expiresIn: seconds });
    },
  };
}
