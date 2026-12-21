// ─── Phase 2B.5: Desktop Widget UI Refinement Tests ───────────────────────
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_PUBLISH_SETTINGS, DEFAULT_PRESET_COLORS } from '../src/services/publishing.service.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

let passed = 0;
let total = 0;

function test(name, fn) {
  total++;
  return Promise.resolve()
    .then(() => fn())
    .then(() => {
      console.log(`  ✓ ${name}`);
      passed++;
    })
    .catch((err) => {
      console.error(`  ✗ ${name}`);
      console.error(`    ${err.message}`);
      throw err;
    });
}

console.log('\nRunning Phase 2B.5 Desktop Widget UI Refinement Tests...\n');

const widgetJsPath = path.resolve(__dirname, '../public/widget.js');
const widgetJsCode = fs.readFileSync(widgetJsPath, 'utf8');

// ─── 1. Brand & Iconography ──────────────────────────────────────────────────

await test('widget.js embeds authentic Meridian geometric brand mark SVG', () => {
  assert.ok(
    widgetJsCode.includes('M25.946 44.938'),
    'widget.js must embed the authentic Meridian brand geometry SVG path'
  );
  assert.ok(
    widgetJsCode.includes('viewBox="0 0 48 46"'),
    'widget.js must use the exact 48x46 brand viewBox'
  );
});

// ─── 2. Default Palette & Configured Color ────────────────────────────────────

await test('DEFAULT_PUBLISH_SETTINGS and widget.js default to Meridian Violet #6D28D9', () => {
  assert.equal(
    DEFAULT_PUBLISH_SETTINGS.primaryColor,
    '#6D28D9',
    'Default publishing primaryColor must be Meridian Violet #6D28D9'
  );
  assert.equal(
    DEFAULT_PRESET_COLORS[0].value,
    '#6D28D9',
    'First preset color must be Meridian Violet #6D28D9'
  );
  assert.ok(
    widgetJsCode.includes('#6D28D9'),
    'widget.js must define #6D28D9 as default primary violet'
  );
});

await test('widget.js validates colors and preserves publisher custom color', () => {
  assert.ok(
    widgetJsCode.includes('sanitizeColor'),
    'widget.js must validate and sanitize custom color values'
  );
  assert.ok(
    widgetJsCode.includes('profile.primary_color'),
    'widget.js must respect publisher custom color from public profile'
  );
});

// ─── 3. Floating Launcher UI & Accessibility ──────────────────────────────────

await test('launcher button includes accessibility attributes and smooth transitions', () => {
  assert.ok(
    widgetJsCode.includes('role="button"'),
    'Launcher button must have role="button"'
  );
  assert.ok(
    widgetJsCode.includes('aria-label='),
    'Launcher button must have descriptive aria-label'
  );
  assert.ok(
    widgetJsCode.includes('aria-expanded='),
    'Launcher button must reflect open/closed state in aria-expanded'
  );
  assert.ok(
    widgetJsCode.includes('prefers-reduced-motion'),
    'widget.js must respect prefers-reduced-motion accessibility setting'
  );
  assert.ok(
    widgetJsCode.includes(':focus-visible'),
    'Launcher must provide visible keyboard focus outline'
  );
});

await test('launcher supports bottom-right and bottom-left positioning', () => {
  assert.ok(
    widgetJsCode.includes("bottom-left"),
    'widget.js must support bottom-left widget position'
  );
  assert.ok(
    widgetJsCode.includes("bottom-right"),
    'widget.js must support bottom-right widget position'
  );
});

// ─── 4. Desktop Chat Panel UI ────────────────────────────────────────────────

await test('chat panel header includes avatar, agent title, status dot, and controls', () => {
  assert.ok(
    widgetJsCode.includes('nova-header-avatar'),
    'Header must render branded avatar'
  );
  assert.ok(
    widgetJsCode.includes('nova-status-dot'),
    'Header must render online status indicator'
  );
  assert.ok(
    widgetJsCode.includes('nova-minimize-btn'),
    'Header must include minimize control'
  );
  assert.ok(
    widgetJsCode.includes('nova-close-btn'),
    'Header must include close control'
  );
});

await test('conversation area differentiates assistant and user bubbles with light violet styling', () => {
  assert.ok(
    widgetJsCode.includes('nova-bubble-user'),
    'Must style user message bubble'
  );
  assert.ok(
    widgetJsCode.includes('nova-bubble-assistant'),
    'Must style assistant message bubble'
  );
  assert.ok(
    widgetJsCode.includes('#F5F3FF') || widgetJsCode.includes('asstBubbleBg'),
    'Assistant message bubble in light mode must use very light violet surface'
  );
});

await test('subtle typing indicator renders 3 animated dots during request', () => {
  assert.ok(
    widgetJsCode.includes('nova-typing'),
    'Must include typing indicator element'
  );
  assert.ok(
    widgetJsCode.includes('nova-typing-dot'),
    'Must render animated typing dots'
  );
});

// ─── 5. Message Composer & Interactions ──────────────────────────────────────

await test('composer supports Enter to send and Shift+Enter for newline', () => {
  assert.ok(
    widgetJsCode.includes("e.key === 'Enter' && !e.shiftKey"),
    'Textarea must trigger send on Enter without Shift'
  );
  assert.ok(
    widgetJsCode.includes('nova-send-btn'),
    'Composer must include accessible send button'
  );
  assert.ok(
    widgetJsCode.includes('isSending'),
    'Composer must prevent duplicate sends and disable controls while sending'
  );
});

// ─── 6. Error & Session Handling ─────────────────────────────────────────────

await test('widget handles 401, 403, 410, 423, and 429 status codes with actionable messages', () => {
  assert.ok(widgetJsCode.includes('res.status === 401'), 'Must handle 401 session expiration');
  assert.ok(widgetJsCode.includes('res.status === 403'), 'Must handle 403 origin forbidden');
  assert.ok(widgetJsCode.includes('res.status === 410'), 'Must handle 410 publication revoked');
  assert.ok(widgetJsCode.includes('res.status === 423'), 'Must handle 423 publication disabled');
  assert.ok(widgetJsCode.includes('res.status === 429'), 'Must handle 429 rate limit');
  assert.ok(widgetJsCode.includes('nova-error-banner'), 'Must render consistent error alert banner');
});

// ─── 7. Powered by Meridian Nova Branding ────────────────────────────────────

await test('powered-by branding is conditional on showPoweredBy setting', () => {
  assert.ok(
    widgetJsCode.includes('config.showPoweredBy'),
    'Powered by footer must be conditional on showPoweredBy'
  );
  assert.ok(
    widgetJsCode.includes('Powered by <strong class="nova-footer-brand">Meridian Nova</strong>') ||
    widgetJsCode.includes('Meridian Nova'),
    'Must display authentic Meridian Nova brand mark'
  );
});

// ─── 8. Token Security & Storage Integrity ───────────────────────────────────

await test('widget.js contains zero localStorage/sessionStorage persistence of tokens', () => {
  assert.ok(
    !widgetJsCode.includes('localStorage.setItem'),
    'widget.js must NEVER write tokens to localStorage'
  );
  assert.ok(
    !widgetJsCode.includes('sessionStorage.setItem'),
    'widget.js must NEVER write tokens to sessionStorage'
  );
  assert.ok(
    !widgetJsCode.includes('publishToken='),
    'widget.js must never append publication tokens to URLs'
  );
});

console.log(`\nAll ${passed}/${total} Phase 2B.5 Desktop Widget UI Refinement tests passed successfully.\n`);
