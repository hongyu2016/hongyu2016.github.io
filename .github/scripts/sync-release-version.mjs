// 读取 Release 事件信息，把 version.json / site.js 里的安装包地址改成 Release 资产地址。
// 由 .github/workflows/sync-release-version.yml 在 apk-v* Release 发布后调用。
// 环境变量：TAG_NAME / RELEASE_BODY / ASSET_URL / ASSET_SIZE / RELEASE_CREATED_AT
import fs from 'node:fs';
import path from 'node:path';

const repoRoot = process.cwd();
const siteDir = path.join(repoRoot, 'source', 'guitar-fretboard');
const versionPath = path.join(siteDir, 'version.json');
const siteJsPath = path.join(siteDir, 'assets', 'site.js');

const tag = String(process.env.TAG_NAME || '').trim();
const body = String(process.env.RELEASE_BODY || '');
const rawAssetUrl = String(process.env.ASSET_URL || '').trim();
const assetSize = Number(process.env.ASSET_SIZE || 0);
const createdAt = String(process.env.RELEASE_CREATED_AT || '').trim();

if (!/^apk-v/.test(tag)) {
  console.error(`[sync] 跳过：tag 不是 apk-v*（${tag}）`);
  process.exit(1);
}
if (!rawAssetUrl) {
  console.error('[sync] 失败：Release 里没有 APK 资产（请确认先上传资产再发布，而不是先发布后上传）');
  process.exit(1);
}

// GitHub 直连地址国内下载慢，统一加 gh-proxy 代理前缀
const PROXY_PREFIX = 'https://gh.monlor.com/';
const assetUrl = `${PROXY_PREFIX}${rawAssetUrl}`;

/* ---------- 解析元数据 ---------- */

function parseMeta(text) {
  const m = text.match(/<!--\s*APK_META\s*([\s\S]*?)-->/);
  if (!m) return null;
  try {
    return JSON.parse(m[1].trim());
  } catch (err) {
    console.error('[sync] APK_META 不是合法 JSON：', err.message);
    return null;
  }
}

function formatBeijingTime(isoOrLocalIso) {
  // Release created_at 是 UTC，元数据里的 buildTime 是北京时间字符串
  const d = new Date(isoOrLocalIso);
  if (Number.isNaN(d.getTime())) return '';
  const bj = new Date(d.getTime() + 8 * 3600 * 1000);
  const p = (n) => String(n).padStart(2, '0');
  return `${bj.getUTCFullYear()}-${p(bj.getUTCMonth() + 1)}-${p(bj.getUTCDate())} ${p(bj.getUTCHours())}:${p(bj.getUTCMinutes())}:${p(bj.getUTCSeconds())}`;
}

const meta = parseMeta(body) || {};
const tagMatch = tag.match(/^apk-v([0-9A-Za-z.\-_]+)-b(\d+)$/);

const version = String(meta.version || (tagMatch && tagMatch[1]) || '');
const buildNumber = Number(meta.buildNumber || (tagMatch && tagMatch[2]) || 0);
if (!version || !buildNumber) {
  console.error(`[sync] 失败：无法从 Release 或 tag 解析版本号（tag=${tag}）`);
  process.exit(1);
}

const releaseNotes = Array.isArray(meta.releaseNotes) && meta.releaseNotes.length
  ? meta.releaseNotes.map(String)
  : body
      .replace(/<!--\s*APK_META[\s\S]*?-->/g, '')
      .split(/\r?\n/)
      .map((line) => line.replace(/^\s*[-*]\s*/, '').trim())
      .filter((line) => line && !/^#|^安装包|^\*\*/.test(line));

const buildTime = String(meta.buildTime || (createdAt ? formatBeijingTime(createdAt) : ''));
const apkSizeMb = assetSize > 0 ? `${(assetSize / 1048576).toFixed(1)} MB` : '';

const next = {
  version,
  buildNumber,
  buildTime,
  apkUrl: assetUrl,
  apkSize: apkSizeMb,
  forceUpdate: meta.forceUpdate === true,
  releaseNotes,
};

/* ---------- 写 version.json ---------- */

fs.writeFileSync(versionPath, `${JSON.stringify(next, null, 2)}\n`);
console.log(`[sync] version.json -> v${version} (b${buildNumber}), ${apkSizeMb || '未知大小'}, ${assetUrl}`);

/* ---------- 同步 site.js 兜底块 ---------- */

if (fs.existsSync(siteJsPath)) {
  const js = fs.readFileSync(siteJsPath, 'utf8');
  const fallbackMatch = js.match(/var FALLBACK = \{[\s\S]*?\};/);
  if (fallbackMatch) {
    let block = fallbackMatch[0];
    const setLine = (key, value) => {
      const re = new RegExp(`(${key}:\\s*)([^,\\n]+)`);
      block = block.replace(re, `$1${value}`);
    };
    setLine('version', `'${version}'`);
    setLine('buildNumber', String(buildNumber));
    if (buildTime) setLine('buildTime', `'${buildTime}'`);
    setLine('apkUrl', `'${assetUrl}'`);
    if (apkSizeMb) setLine('apkSize', `'${apkSizeMb}'`);
    const nextJs = js.replace(fallbackMatch[0], block);
    if (nextJs !== js) {
      fs.writeFileSync(siteJsPath, nextJs);
      console.log('[sync] site.js FALLBACK 已同步');
    }
  }
}
