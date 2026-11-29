import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
} from '@aws-sdk/client-s3';
import { requireCondition } from './errors.js';
let client;
function storage() {
  requireCondition(
    process.env.R2_BUCKET_NAME === 'jarne-documentos' &&
      process.env.R2_ACCESS_KEY_ID &&
      process.env.R2_SECRET_ACCESS_KEY,
    'Armazenamento indisponível.',
    503,
  );
  const expected = `https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`;
  requireCondition(
    process.env.R2_ENDPOINT === expected,
    'Configuração de armazenamento inválida.',
    503,
  );
  return (client ||= new S3Client({
    region: 'auto',
    endpoint: expected,
    maxAttempts: 2,
    credentials: {
      accessKeyId: process.env.R2_ACCESS_KEY_ID,
      secretAccessKey: process.env.R2_SECRET_ACCESS_KEY,
    },
  }));
}
export function decodeUpload(input) {
  requireCondition(
    typeof input?.name === 'string' &&
      input.name.length <= 200 &&
      /\.(pdf|png|jpe?g|xlsx?|docx?|csv|txt)$/i.test(input.name),
    'Formato de arquivo inválido.',
    422,
  );
  requireCondition(
    typeof input.dataUrl === 'string' && input.dataUrl.length < 1500000,
    'O arquivo deve ter até 1 MB.',
    422,
  );
  const match = /^data:[^;,]*;base64,([A-Za-z0-9+/=]+)$/.exec(input.dataUrl);
  requireCondition(match, 'Arquivo inválido.', 422);
  const body = Buffer.from(match[1], 'base64');
  requireCondition(
    body.length > 0 && body.length <= 1024 * 1024,
    'O arquivo deve ter entre 1 byte e 1 MB.',
    422,
  );
  const ext = input.name.split('.').at(-1).toLowerCase();
  const types = {
    pdf: 'application/pdf',
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    txt: 'text/plain',
    csv: 'text/csv',
    doc: 'application/msword',
    xls: 'application/vnd.ms-excel',
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  };
  const hex = body.subarray(0, 8).toString('hex');
  const valid =
    ext === 'pdf'
      ? body.subarray(0, 5).toString() === '%PDF-'
      : ext === 'png'
        ? hex === '89504e470d0a1a0a'
        : ['jpg', 'jpeg'].includes(ext)
          ? hex.startsWith('ffd8ff')
          : ['docx', 'xlsx'].includes(ext)
            ? hex.startsWith('504b0304')
            : ['doc', 'xls'].includes(ext)
              ? hex === 'd0cf11e0a1b11ae1'
              : !body.includes(0);
  requireCondition(valid, 'O conteúdo não corresponde ao formato informado.', 422);
  return {
    body,
    mime: types[ext],
    name: input.name.replace(/[\x00-\x1f/\\]/g, '_'),
    bytes: body.length,
  };
}
export const putObject = (key, file) =>
  storage().send(
    new PutObjectCommand({
      Bucket: process.env.R2_BUCKET_NAME,
      Key: key,
      Body: file.body,
      ContentType: file.mime,
    }),
  );
export const getObject = (key) =>
  storage().send(new GetObjectCommand({ Bucket: process.env.R2_BUCKET_NAME, Key: key }));
export const deleteObject = (key) =>
  storage().send(new DeleteObjectCommand({ Bucket: process.env.R2_BUCKET_NAME, Key: key }));
