import { AMBIGUOUS_PUNCT_KEYS, isDaqianKey } from './keymap.ts';
import { segmentSyllables } from './segmenter.ts';
import type { InputChunk } from './types.ts';

/**
 * Curated common lowercase English & tech vocabulary that should stay as PASSTHROUGH
 * even when accidentally parseable as untoned Zhuyin syllables.
 */
const COMMON_ENGLISH_WORDS = new Set([
  // High-frequency everyday words
  'the', 'be', 'to', 'of', 'and', 'in', 'that', 'have', 'it', 'for', 'not', 'on', 'with',
  'he', 'as', 'you', 'do', 'at', 'this', 'but', 'his', 'by', 'from', 'they', 'we', 'say',
  'her', 'she', 'or', 'an', 'will', 'my', 'one', 'all', 'would', 'there', 'their', 'what',
  'out', 'if', 'about', 'who', 'get', 'which', 'go', 'me', 'when', 'make', 'can', 'like',
  'time', 'no', 'just', 'him', 'know', 'take', 'into', 'year', 'your', 'good', 'some',
  'could', 'them', 'see', 'other', 'than', 'then', 'now', 'look', 'only', 'come', 'its',
  'over', 'think', 'also', 'back', 'after', 'use', 'two', 'how', 'our', 'work', 'first',
  'well', 'way', 'even', 'new', 'want', 'because', 'any', 'these', 'give', 'day', 'most',
  'us', 'is', 'are', 'was', 'were', 'been', 'has', 'had', 'did', 'does', 'done', 'ok',
  'okay', 'yes', 'no', 'hi', 'hey', 'hello', 'bye', 'thanks', 'thank', 'sorry', 'please',
  'nice', 'cool', 'great', 'fine', 'sure', 'maybe', 'why', 'where', 'here', 'today',
  'tomorrow', 'yesterday', 'morning', 'night', 'week', 'month', 'home', 'office', 'room',
  'mail', 'email', 'phone', 'call', 'chat', 'msg', 'message', 'meeting', 'team', 'group',
  'project', 'task', 'plan', 'idea', 'note', 'notes', 'doc', 'docs', 'pdf', 'csv', 'txt',
  'link', 'page', 'site', 'web', 'app', 'tool', 'tools', 'demo', 'sample', 'example',
  'test', 'tests', 'testing', 'check', 'review', 'draft', 'final', 'update', 'version',
  'help', 'info', 'about', 'start', 'stop', 'open', 'close', 'save', 'copy', 'paste',
  'send', 'read', 'write', 'edit', 'delete', 'remove', 'add', 'create', 'show', 'hide',
  'find', 'search', 'filter', 'sort', 'list', 'view', 'print', 'share', 'export', 'import',
  'upload', 'download', 'sync', 'reset', 'clear', 'undo', 'redo', 'next', 'prev', 'back',
  // Common developer / tech terms
  'api', 'sdk', 'cli', 'gui', 'ui', 'ux', 'ai', 'ml', 'llm', 'db', 'sql', 'nosql', 'http',
  'https', 'url', 'uri', 'dns', 'ip', 'tcp', 'udp', 'ssh', 'ssl', 'tls', 'jwt', 'oauth',
  'json', 'yaml', 'yml', 'xml', 'html', 'css', 'scss', 'js', 'ts', 'jsx', 'tsx', 'mjs',
  'cjs', 'py', 'go', 'rs', 'java', 'cpp', 'php', 'rb', 'sh', 'bash', 'zsh', 'git', 'github',
  'gitlab', 'pr', 'mr', 'ci', 'cd', 'dev', 'prod', 'stage', 'staging', 'local', 'localhost',
  'docker', 'k8s', 'aws', 'gcp', 'azure', 'linux', 'mac', 'macos', 'windows', 'ubuntu',
  'ios', 'android', 'chrome', 'safari', 'firefox', 'edge', 'node', 'npm', 'pnpm', 'yarn',
  'vite', 'vitest', 'react', 'vue', 'svelte', 'next', 'nuxt', 'astro', 'tailwind', 'webpack',
  'eslint', 'prettier', 'tsconfig', 'package', 'readme', 'license', 'changelog', 'todo',
  'fix', 'bug', 'feat', 'chore', 'refactor', 'perf', 'style', 'build', 'deploy', 'release',
  'branch', 'commit', 'push', 'pull', 'merge', 'rebase', 'fetch', 'clone', 'fork', 'repo',
  'issue', 'tag', 'diff', 'patch', 'log', 'logs', 'debug', 'trace', 'warn', 'warning',
  'error', 'errors', 'fatal', 'panic', 'null', 'nil', 'none', 'nan', 'true', 'false',
  'void', 'const', 'let', 'var', 'func', 'function', 'class', 'type', 'interface', 'enum',
  'async', 'await', 'return', 'throw', 'try', 'catch', 'import', 'export', 'default',
  'public', 'private', 'static', 'index', 'main', 'src', 'dist', 'out', 'bin', 'lib',
  'core', 'utils', 'helper', 'helpers', 'config', 'env', 'port', 'host', 'path', 'route',
  'router', 'server', 'client', 'worker', 'cache', 'store', 'state', 'props', 'hook',
  'hooks', 'model', 'schema', 'query', 'token', 'auth', 'login', 'logout', 'user', 'users',
  'admin', 'role', 'id', 'key', 'keys', 'value', 'values', 'data', 'item', 'items', 'file',
  'files', 'dir', 'folder', 'name', 'title', 'label', 'text', 'string', 'number', 'bool',
  'array', 'map', 'set', 'list', 'tree', 'graph', 'node', 'edge', 'score', 'rank', 'count',
  'size', 'width', 'height', 'color', 'font', 'icon', 'image', 'img', 'svg', 'png', 'webp',
  'video', 'audio', 'input', 'output', 'result', 'results', 'status', 'code', 'world',
]);

// Explicit passthrough spans: URLs, emails, newlines, CJK + fullwidth punctuation
const HARD_PASSTHROUGH_RE =
  /https?:\/\/[^\s\u3000-\u303F\u3400-\u9FFF\uFF00-\uFFEF]+|[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}|\r?\n+|[\u3400-\u9FFF\uF900-\uFAFF\u3000-\u303F\uFF00-\uFFEF]+/g;

function pushChunk(chunks: InputChunk[], kind: InputChunk['kind'], text: string, startOffset: number) {
  if (!text) return;
  const endOffset = startOffset + text.length;
  const prev = chunks[chunks.length - 1];
  if (prev && prev.kind === kind && prev.endOffset === startOffset) {
    prev.text += text;
    prev.endOffset = endOffset;
    return;
  }
  chunks.push({ kind, text, startOffset, endOffset });
}

interface RawToken {
  text: string;
  start: number;
  isSpace: boolean;
}

function splitBySpaces(segment: string, baseOffset: number): RawToken[] {
  const tokens: RawToken[] = [];
  let i = 0;
  while (i < segment.length) {
    const start = i;
    if (segment[i] === ' ' || segment[i] === '\t') {
      while (i < segment.length && (segment[i] === ' ' || segment[i] === '\t')) i++;
      tokens.push({ text: segment.slice(start, i), start: baseOffset + start, isSpace: true });
    } else {
      while (i < segment.length && segment[i] !== ' ' && segment[i] !== '\t') i++;
      tokens.push({ text: segment.slice(start, i), start: baseOffset + start, isSpace: false });
    }
  }
  return tokens;
}

function isPureDigits(s: string): boolean {
  return /^\d+$/.test(s);
}

function isUpperEnglishWord(s: string): boolean {
  return /[A-Z]/.test(s) && /^[A-Za-z0-9_-]+$/.test(s);
}

function isLowerEnglishWord(s: string): boolean {
  return /^[a-z]{2,}$/.test(s);
}

function isLiteralPunctOrNonDaqian(s: string): boolean {
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (isDaqianKey(ch) && !AMBIGUOUS_PUNCT_KEYS.has(ch)) return false;
  }
  return true;
}

/**
 * Decide whether a single non-space token should stay PASSTHROUGH.
 */
function shouldKeepTokenAsPassthrough(
  token: string,
  validSyllables: ReadonlySet<string>,
  preserveEnglish: boolean,
): boolean {
  if (isPureDigits(token)) return true;
  if (isLiteralPunctOrNonDaqian(token)) return true;

  // Contains characters completely outside the Daqian keymap (except uppercase checked below)
  let hasNonDaqian = false;
  for (let i = 0; i < token.length; i++) {
    if (!isDaqianKey(token[i])) {
      hasNonDaqian = true;
      break;
    }
  }

  if (preserveEnglish && isUpperEnglishWord(token)) return true;

  if (preserveEnglish && isLowerEnglishWord(token)) {
    if (COMMON_ENGLISH_WORDS.has(token)) return true;
    const trial = segmentSyllables(token, validSyllables);
    if (trial.invalidCharCount > 0 || trial.syllables.length === 0) return true;
  }

  // If the entire token has non-Daqian chars and no valid Zhuyin syllables at all
  if (hasNonDaqian) {
    const trial = segmentSyllables(token, validSyllables);
    if (trial.syllables.length === 0) return true;
  }

  return false;
}

/**
 * Process a non-hard-passthrough span, splitting on spaces while keeping spaces
 * that belong to Daqian first-tone syllables inside ZHUYIN_CANDIDATE chunks.
 */
function classifySpan(
  span: string,
  baseOffset: number,
  validSyllables: ReadonlySet<string>,
  preserveEnglish: boolean,
  out: InputChunk[],
) {
  const tokens = splitBySpaces(span, baseOffset);
  if (tokens.length === 0) return;

  const kinds: ('ZHUYIN' | 'PASS' | 'SPACE')[] = tokens.map((t) => {
    if (t.isSpace) return 'SPACE';
    return shouldKeepTokenAsPassthrough(t.text, validSyllables, preserveEnglish) ? 'PASS' : 'ZHUYIN';
  });

  // Resolve each space token based on its neighbors:
  // - Single space immediately after a ZHUYIN token whose trailing syllable can take tone-1:
  //   keep it attached to ZHUYIN if followed by ZHUYIN or end-of-span!
  // - Space adjacent to PASS (e.g. "5k4 API nj04") stays PASSTHROUGH so " API " keeps its spaces.
  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    const kind = kinds[i];

    if (kind === 'ZHUYIN') {
      // Split off non-Daqian prefix/suffix characters (e.g. quotes or parentheses around Zhuyin)
      let start = 0;
      let end = tok.text.length;
      while (start < end && !isDaqianKey(tok.text[start])) start++;
      while (end > start && !isDaqianKey(tok.text[end - 1])) end--;

      if (start > 0) {
        pushChunk(out, 'PASSTHROUGH', tok.text.slice(0, start), tok.start);
      }
      if (end > start) {
        pushChunk(out, 'ZHUYIN_CANDIDATE', tok.text.slice(start, end), tok.start + start);
      }
      if (end < tok.text.length) {
        pushChunk(out, 'PASSTHROUGH', tok.text.slice(end), tok.start + end);
      }
    } else if (kind === 'PASS') {
      pushChunk(out, 'PASSTHROUGH', tok.text, tok.start);
    } else {
      // SPACE token
      const prevKind = i > 0 ? kinds[i - 1] : null;
      const nextKind = i + 1 < tokens.length ? kinds[i + 1] : null;

      if (prevKind === 'ZHUYIN' && tok.text === ' ' && nextKind !== 'PASS') {
        // Explicit tone-1 space at end of Zhuyin chunk or between two Zhuyin tokens (e.g. "su3cl3 a8 ")
        pushChunk(out, 'ZHUYIN_CANDIDATE', tok.text, tok.start);
      } else if (prevKind === 'ZHUYIN' && nextKind === 'PASS') {
        // Check if the preceding Zhuyin token ends in an untoned body (needs space as tone-1)
        // vs already has an explicit tone key (space belongs to PASSTHROUGH before English word).
        const prevText = tokens[i - 1].text;
        const lastCh = prevText[prevText.length - 1];
        const endsWithTone = lastCh === '3' || lastCh === '4' || lastCh === '6' || lastCh === '7';
        if (!endsWithTone && tok.text.length >= 2) {
          // First space completes tone-1, remaining space separates the English word
          pushChunk(out, 'ZHUYIN_CANDIDATE', ' ', tok.start);
          pushChunk(out, 'PASSTHROUGH', tok.text.slice(1), tok.start + 1);
        } else {
          pushChunk(out, 'PASSTHROUGH', tok.text, tok.start);
        }
      } else {
        pushChunk(out, 'PASSTHROUGH', tok.text, tok.start);
      }
    }
  }
}

/**
 * Stage 1: Split raw input into ZHUYIN_CANDIDATE and PASSTHROUGH chunks,
 * preserving URLs, emails, digits, CJK, English words, and line breaks.
 */
export function tokenizeInput(
  input: string,
  validSyllables: ReadonlySet<string>,
  preserveEnglish = true,
): InputChunk[] {
  if (!input) return [];
  const chunks: InputChunk[] = [];
  HARD_PASSTHROUGH_RE.lastIndex = 0;

  let cursor = 0;
  let match: RegExpExecArray | null;
  while ((match = HARD_PASSTHROUGH_RE.exec(input)) !== null) {
    if (match.index > cursor) {
      classifySpan(input.slice(cursor, match.index), cursor, validSyllables, preserveEnglish, chunks);
    }
    pushChunk(chunks, 'PASSTHROUGH', match[0], match.index);
    cursor = match.index + match[0].length;
  }

  if (cursor < input.length) {
    classifySpan(input.slice(cursor), cursor, validSyllables, preserveEnglish, chunks);
  }

  return chunks;
}
