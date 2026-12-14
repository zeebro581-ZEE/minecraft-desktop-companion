// The pet's clipboard sidekick: copy something, press the hotkey, the pet reads it out in a
// speech bubble. Everything in here runs in the main process so the API key is never reachable
// from the page, which is sandboxed.
import fs from 'node:fs';
import path from 'node:path';
import { app, clipboard, safeStorage } from 'electron';

/** Keep requests small and cheap; anything longer is cut with a note. */
const MAX_INPUT_CHARS = 6000;
const CLAUDE_URL = 'https://api.anthropic.com/v1/messages';
const CLAUDE_MODEL = 'claude-haiku-5-5';
const OLLAMA_URL = 'http://127.0.0.1:11434';
const CLAUDE_TIMEOUT_MS = 30_000;
// A local model has to be read off disk the first time it is asked anything, which on a
// cold start is far slower than the answer itself.
const OLLAMA_TIMEOUT_MS = 180_000;
// Keep it in memory between questions so the second answer is quick.
const OLLAMA_KEEP_ALIVE = '10m';

/** What the pet does with whatever you copied. */
export const CLIPBOARD_ACTIONS = {
  auto: 'Whatever fits',
  summarize: 'Summarize it',
  explain: 'Explain it',
  translate: 'Translate to English',
  rewrite: 'Rewrite it clearly',
  reply: 'Draft a reply',
};

const INSTRUCTIONS = {
  // Written as a strict first-match list: smaller local models follow a checklist far more
  // reliably than they follow a description of what to do.
  auto:
    'Choose exactly one job, taking the first rule that applies:\n' +
    '1. Not written in English? Translate it into English and do nothing else.\n' +
    '2. Source code? Say what it does.\n' +
    '3. A message, email or chat you are clearly expected to answer? Draft a short reply.\n' +
    '4. Longer than a few sentences? Summarize it.\n' +
    '5. A question? Answer it.\n' +
    'Otherwise explain what it is.',
  summarize: 'Summarize it, keeping the points that matter.',
  explain: 'Explain what it is and what it does, plainly.',
  translate: 'Translate it into English. If it is already English, say so and translate nothing.',
  rewrite: 'Rewrite it to be clearer and easier to read. Give the rewrite only.',
  reply: 'Draft a short reply to it, in the same register as the original.',
};

const MOODS = ['happy', 'curious', 'excited', 'sad'];

// The persona is deliberately kept to a note about tone at the end. Saying up front "you are
// a small pet" makes smaller models play the part and refuse work — "I'm a pet, I don't speak
// French" — instead of just doing the job.
const SYSTEM = (instruction) =>
  [
    'You process a piece of text the user has copied to their clipboard.',
    '',
    instruction,
    '',
    'Always carry out the job on the text exactly as given. Never refuse, never ask a question',
    'back, never explain what you are or are not able to do, and never request a different input.',
    '',
    'Answer in at most 120 words of plain text. No markdown, no headings, no bullet characters,',
    'no preamble such as "Sure" or "Here is" — the answer only. Keep the voice warm and brief,',
    'as a small desktop companion would speak.',
    `On a final line on its own, write MOOD: followed by one of ${MOODS.join(', ')}.`,
  ].join('\n');

const keyFile = () => path.join(app.getPath('userData'), 'claude-key.bin');

/** The key is encrypted with the user's own OS credentials, never written in plain text. */
export function saveApiKey(key) {
  if (!key) {
    fs.rmSync(keyFile(), { force: true });
    return;
  }
  if (!safeStorage.isEncryptionAvailable()) throw new Error('This system cannot store a key securely.');
  fs.mkdirSync(path.dirname(keyFile()), { recursive: true });
  fs.writeFileSync(keyFile(), safeStorage.encryptString(key.trim()));
}

export function loadApiKey() {
  try {
    return safeStorage.decryptString(fs.readFileSync(keyFile()));
  } catch {
    return process.env.ANTHROPIC_API_KEY?.trim() || null;
  }
}

export const hasApiKey = () => Boolean(loadApiKey());

/**
 * The local models Ollama has, smallest first. Checked on demand, so Ollama can be started,
 * stopped or given new models at any time without restarting the pet.
 */
export async function ollamaModels() {
  try {
    const res = await fetch(`${OLLAMA_URL}/api/tags`, { signal: AbortSignal.timeout(1500) });
    if (!res.ok) return [];
    const { models } = await res.json();
    return (models ?? [])
      .map((m) => ({ name: m.name, size: m.size ?? 0 }))
      .sort((a, b) => a.size - b.size);
  } catch {
    return [];
  }
}

/**
 * Which local model to use: the one chosen in the menu if it is still installed, otherwise
 * the smallest, because a sidekick that answers quickly beats one that answers cleverly.
 */
export async function pickOllamaModel(preferred) {
  const models = await ollamaModels();
  if (!models.length) return null;
  return models.find((m) => m.name === preferred)?.name ?? models[0].name;
}

/** Claude when a key is set, otherwise a local Ollama model, otherwise nothing. */
export async function describeProvider(preferred) {
  if (hasApiKey()) return { kind: 'claude', label: `Claude (${CLAUDE_MODEL})` };
  const model = await pickOllamaModel(preferred);
  if (model) return { kind: 'ollama', label: `Ollama (${model})`, model };
  return { kind: 'none', label: 'Not set up' };
}

async function askClaude(system, text) {
  const res = await fetch(CLAUDE_URL, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': loadApiKey(),
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model: CLAUDE_MODEL,
      max_tokens: 400,
      system,
      messages: [{ role: 'user', content: text }],
    }),
    signal: AbortSignal.timeout(CLAUDE_TIMEOUT_MS),
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    if (res.status === 401) throw new Error('That API key was refused. Set it again from the tray.');
    if (res.status === 429) throw new Error('Rate limited — try again in a moment.');
    throw new Error(`Claude returned ${res.status}. ${detail.slice(0, 120)}`);
  }
  const data = await res.json();
  return data.content?.map((c) => c.text ?? '').join('').trim();
}

async function askOllama(system, text, model) {
  const res = await fetch(`${OLLAMA_URL}/api/chat`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      model,
      stream: false,
      keep_alive: OLLAMA_KEEP_ALIVE,
      options: { num_predict: 400 },
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: text },
      ],
    }),
    signal: AbortSignal.timeout(OLLAMA_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`Ollama returned ${res.status}.`);
  const data = await res.json();
  return data.message?.content?.trim();
}

/**
 * Pulls the "MOOD: happy" line out of the answer. Smaller local models put it in the middle,
 * punctuate it their own way, or leave it out entirely, so this is forgiving and the mood
 * simply falls back to happy.
 */
function splitMood(reply) {
  const text = (reply ?? '').trim();
  // \p{L} so a model that answers in another language cannot leave the line stranded.
  const match = /^[\s*_-]*MOOD\s*[:\-\u2013]\s*(\p{L}+)[\s*_.!]*$/imu.exec(text);
  if (!match) return { text, emote: 'happy' };
  const emote = match[1].toLowerCase();
  return {
    text: (text.slice(0, match.index) + text.slice(match.index + match[0].length)).trim(),
    emote: MOODS.includes(emote) ? emote : 'happy',
  };
}

/**
 * Reads the clipboard and asks the chosen provider about it.
 * Returns { text, emote } to say, or throws with something worth showing the user.
 */
export async function askAboutClipboard(action = 'auto', preferredModel = '') {
  const clip = clipboard.readText().trim();
  if (!clip) throw new Error('Nothing copied yet — copy some text first, then press the keys again.');

  const text =
    clip.length > MAX_INPUT_CHARS
      ? `${clip.slice(0, MAX_INPUT_CHARS)}\n\n[cut here — only the first part was sent]`
      : clip;

  const system = SYSTEM(INSTRUCTIONS[action] ?? INSTRUCTIONS.auto);
  const provider = await describeProvider(preferredModel);
  if (provider.kind === 'none') {
    throw new Error('No brain yet. Add a Claude API key from the tray, or run Ollama locally.');
  }

  const reply =
    provider.kind === 'claude' ? await askClaude(system, text) : await askOllama(system, text, provider.model);
  const said = splitMood(reply ?? '');
  // Small local models sometimes return the mood line and nothing else, which would leave an
  // empty bubble; say so plainly instead, and point at the thing that fixes it.
  if (!said.text) {
    throw new Error(
      provider.kind === 'ollama'
        ? 'The local model answered with nothing. Smaller models do this; try again, or pick a bigger one under Local model in the tray.'
        : 'The answer came back empty. Try again.',
    );
  }
  return said;
}
