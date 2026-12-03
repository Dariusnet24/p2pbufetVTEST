// backend/services/storage/s3.driver.js
// Driver opcional S3-compatible (Railway Storage Bucket / Tigris / AWS S3 / R2).
// Solo se carga si STORAGE_DRIVER=s3.
//
// Requiere instalar el SDK en el backend:
//   npm install @aws-sdk/client-s3
//
// Variables: S3_BUCKET, S3_ENDPOINT, S3_REGION, S3_ACCESS_KEY_ID,
//            S3_SECRET_ACCESS_KEY, S3_FORCE_PATH_STYLE, S3_SSE

const { S3_CONFIG } = require('../../config/storage');

let sdk = null;
let client = null;

function loadSdk() {
  if (sdk) return sdk;
  try {
    // eslint-disable-next-line global-require
    sdk = require('@aws-sdk/client-s3');
  } catch {
    const err = new Error(
      'Almacenamiento S3 seleccionado pero falta la dependencia. ' +
      'Ejecuta: npm install @aws-sdk/client-s3'
    );
    err.status = 503;
    throw err;
  }
  return sdk;
}

function getClient() {
  if (client) return client;
  const { S3Client } = loadSdk();
  client = new S3Client({
    region: S3_CONFIG.region,
    endpoint: S3_CONFIG.endpoint,
    forcePathStyle: S3_CONFIG.forcePathStyle,
    credentials: {
      accessKeyId: S3_CONFIG.accessKeyId,
      secretAccessKey: S3_CONFIG.secretAccessKey
    }
  });
  return client;
}

function assertConfig() {
  if (!S3_CONFIG.bucket || !S3_CONFIG.endpoint || !S3_CONFIG.accessKeyId) {
    const err = new Error('Configuración S3 incompleta (S3_BUCKET/S3_ENDPOINT/credenciales)');
    err.status = 503;
    throw err;
  }
}

async function put(key, buffer, { contentType } = {}) {
  assertConfig();
  const { PutObjectCommand } = loadSdk();
  await getClient().send(new PutObjectCommand({
    Bucket: S3_CONFIG.bucket,
    Key: key,
    Body: buffer,
    ContentType: contentType || 'application/octet-stream',
    ServerSideEncryption: process.env.S3_SSE || 'AES256'
  }));
  return { key, size: buffer.length };
}

async function get(key) {
  assertConfig();
  const { GetObjectCommand } = loadSdk();
  const res = await getClient().send(new GetObjectCommand({
    Bucket: S3_CONFIG.bucket,
    Key: key
  }));
  return { stream: res.Body, size: res.ContentLength || 0 };
}

async function read(key) {
  const { stream } = await get(key);
  const chunks = [];
  for await (const chunk of stream) chunks.push(chunk);
  return Buffer.concat(chunks);
}

async function remove(key) {
  assertConfig();
  const { DeleteObjectCommand } = loadSdk();
  await getClient().send(new DeleteObjectCommand({
    Bucket: S3_CONFIG.bucket,
    Key: key
  }));
  return { removed: true };
}

async function health() {
  assertConfig();
  const { HeadBucketCommand } = loadSdk();
  await getClient().send(new HeadBucketCommand({ Bucket: S3_CONFIG.bucket }));
  return { driver: 's3', bucket: S3_CONFIG.bucket, ok: true };
}

module.exports = { name: 's3', put, get, read, remove, health };
