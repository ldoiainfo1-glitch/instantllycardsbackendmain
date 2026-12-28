import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import crypto from 'crypto';

export const MAX_CHAT_FILE_BYTES = 100 * 1024 * 1024;

const BUCKET = process.env.S3_BUCKET || 'instantlly-media-prod';
const REGION = process.env.AWS_REGION || 'ap-south-1';
// Types a browser would execute if opened from our CDN are stored as plain downloads.
const ACTIVE_TYPES = /(html|svg|javascript|ecmascript|xml)/i;

const publicBase = () =>
  process.env.CLOUDFRONT_HOST
    ? `https://${process.env.CLOUDFRONT_HOST}`
    : `https://${BUCKET}.s3.${REGION}.amazonaws.com`;

/** True for files uploaded to chat storage, so media messages can't point anywhere else. */
export const isChatFileUrl = (url: string) =>
  url.startsWith(`${publicBase()}/chat-files/`) || url.startsWith(`${publicBase()}/chat-images/`);

export function chatFileHeaders(name: string, mime: string) {
  const safeName = name.replace(/[^\w.\-]+/g, '_').slice(-100) || 'file';
  const contentType =
    /^[\w.+-]+\/[\w.+-]+$/.test(mime) && !ACTIVE_TYPES.test(mime) ? mime : 'application/octet-stream';
  const inline = /^(image|video|audio)\//.test(contentType) || contentType === 'application/pdf';
  return { safeName, contentType, disposition: `${inline ? 'inline' : 'attachment'}; filename="${safeName}"` };
}

/** A one-time upload link, so large files go straight from the phone to S3. */
export async function presignChatUpload(userId: number, name: string, mime: string, size: number) {
  const { safeName, contentType, disposition } = chatFileHeaders(name, mime);
  const key = `chat-files/${userId}/${Date.now()}-${crypto.randomBytes(8).toString('hex')}/${safeName}`;
  const client = new S3Client({
    region: REGION,
    // Otherwise the SDK signs a checksum of an empty body into the link.
    requestChecksumCalculation: 'WHEN_REQUIRED',
    credentials: {
      accessKeyId: process.env.AWS_ACCESS_KEY_ID!,
      secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY!,
    },
  });
  const command = new PutObjectCommand({
    Bucket: BUCKET,
    Key: key,
    ContentType: contentType,
    ContentDisposition: disposition,
    ContentLength: size,
  });
  const uploadUrl = await getSignedUrl(client, command, {
    expiresIn: 3600,
    signableHeaders: new Set(['content-type', 'content-disposition', 'content-length']),
  });
  return {
    uploadUrl,
    fileUrl: `${publicBase()}/${key}`,
    headers: { 'Content-Type': contentType, 'Content-Disposition': disposition },
  };
}
