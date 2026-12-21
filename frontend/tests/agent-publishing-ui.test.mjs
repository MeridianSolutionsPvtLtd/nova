// ─── Agent Publishing UI & Embed Code Contract Tests ────────────────
import assert from 'node:assert/strict';
import {
  PUBLISHING_CHANNELS,
  WIDGET_MODES,
  WIDGET_THEMES,
  WIDGET_POSITIONS,
  DEFAULT_PUBLISH_SETTINGS,
  DEFAULT_PRESET_COLORS,
  isLivePublishingAvailable,
  generateDraftPublishToken,
  normalizePublishSettings,
  generateEmbedSnippets,
  getStoredPublishSettings,
  saveDraftPublishSettings,
  MOCK_PREVIEW_MESSAGES,
} from '../src/services/publishing.service.js';

let passed = 0;
let total = 0;

function test(name, fn) {
  total++;
  try {
    fn();
    console.log(`  ✓ ${name}`);
    passed++;
  } catch (err) {
    console.error(`  ✗ ${name}`);
    console.error(`    ${err.message}`);
    throw err;
  }
}

console.log('\nRunning Agent Publishing UI & Embed Contract Tests...\n');

// ─── 1. Backend Status & Feature Guard ─────────────────────────────
test('isLivePublishingAvailable returns false (Phase 2A prototype guard)', () => {
  assert.equal(
    isLivePublishingAvailable(),
    false,
    'Live publishing must be explicitly marked as false until backend endpoints are verified'
  );
});

// ─── 2. Default Settings & Constants ──────────────────────────────
test('DEFAULT_PUBLISH_SETTINGS has complete and safe defaults', () => {
  assert.equal(DEFAULT_PUBLISH_SETTINGS.channel, PUBLISHING_CHANNELS.WEBSITE);
  assert.equal(DEFAULT_PUBLISH_SETTINGS.widgetMode, WIDGET_MODES.FLOATING);
  assert.equal(DEFAULT_PUBLISH_SETTINGS.theme, WIDGET_THEMES.LIGHT);
  assert.equal(DEFAULT_PUBLISH_SETTINGS.primaryColor, '#6D28D9');
  assert.equal(DEFAULT_PUBLISH_SETTINGS.widgetPosition, WIDGET_POSITIONS.BOTTOM_RIGHT);
  assert.ok(DEFAULT_PUBLISH_SETTINGS.greetingMessage.length > 0);
});

test('DEFAULT_PRESET_COLORS contains valid hex values', () => {
  assert.ok(DEFAULT_PRESET_COLORS.length >= 4);
  DEFAULT_PRESET_COLORS.forEach((color) => {
    assert.ok(
      /^#([0-9A-Fa-f]{6})$/.test(color.value),
      `Invalid preset color format: ${color.value}`
    );
  });
});

// ─── 3. Settings Normalizer & Input Validation ─────────────────────
test('normalizePublishSettings sanitizes colors and handles fallbacks', () => {
  // Invalid color should fallback to default
  const invalidColorResult = normalizePublishSettings({ primaryColor: 'not-a-color' });
  assert.equal(invalidColorResult.primaryColor, '#6D28D9');

  // Valid 3-char hex
  const validHex3 = normalizePublishSettings({ primaryColor: '#FFF' });
  assert.equal(validHex3.primaryColor, '#FFF');

  // Valid 6-char hex
  const validHex6 = normalizePublishSettings({ primaryColor: '#059669' });
  assert.equal(validHex6.primaryColor, '#059669');

  // Invalid mode fallbacks to floating
  const invalidModeResult = normalizePublishSettings({ widgetMode: 'super-popup' });
  assert.equal(invalidModeResult.widgetMode, WIDGET_MODES.FLOATING);

  // Fallback agentTitle from agent entity
  const agentFallbackResult = normalizePublishSettings({}, { name: 'Support Bot Alpha' });
  assert.equal(agentFallbackResult.agentTitle, 'Support Bot Alpha');
});

// ─── 4. Draft Publishing Token Generation ──────────────────────────
test('generateDraftPublishToken generates clean, credential-free token', () => {
  const token = generateDraftPublishToken('agent-123_test');
  assert.ok(token.startsWith('draft_'), `Expected token to start with draft_, got: ${token}`);
  assert.ok(token.includes('agent-123_test'));
  
  // Must NOT look like a JWT
  assert.ok(!token.includes('.ey'), 'Token must never look like a JWT');
  assert.ok(!token.toLowerCase().includes('bearer'));
});

// ─── 5. Embed Snippets Generation & Security Checks ────────────────
test('generateEmbedSnippets produces script, iframe, and standalone URL', () => {
  const publishToken = 'draft_preview_xyz123';
  const settings = {
    widgetMode: WIDGET_MODES.FLOATING,
    primaryColor: '#7C3AED',
    theme: WIDGET_THEMES.DARK,
    agentTitle: 'Customer Assistant',
    greetingMessage: 'Welcome to our platform!',
    widgetPosition: WIDGET_POSITIONS.BOTTOM_RIGHT,
  };

  const { standaloneUrl, scriptSnippet, iframeSnippet } = generateEmbedSnippets({
    publishToken,
    settings,
    baseUrl: 'https://preview.nova.internal',
  });

  // 1. Script snippet verification
  assert.ok(scriptSnippet.includes('<script'));
  assert.ok(scriptSnippet.includes('src="https://preview.nova.internal/widget.js"'));
  assert.ok(scriptSnippet.includes('data-agent-token="draft_preview_xyz123"'));
  assert.ok(scriptSnippet.includes('data-color="#7C3AED"'));
  assert.ok(scriptSnippet.includes('data-position="bottom-right"'));
  assert.ok(scriptSnippet.includes('data-theme="dark"'));

  // 2. Iframe snippet verification
  assert.ok(iframeSnippet.includes('<iframe'));
  assert.ok(iframeSnippet.includes('src="https://preview.nova.internal/embed/draft_preview_xyz123'));
  assert.ok(iframeSnippet.includes('title="Customer Assistant"'));
  assert.ok(iframeSnippet.includes('allow="clipboard-write"'));

  // 3. Standalone URL parameters verification
  const parsedUrl = new URL(standaloneUrl);
  assert.equal(parsedUrl.pathname, '/embed/draft_preview_xyz123');
  assert.equal(parsedUrl.searchParams.get('mode'), 'floating');
  assert.equal(parsedUrl.searchParams.get('theme'), 'dark');
  assert.equal(parsedUrl.searchParams.get('color'), '7C3AED');
  assert.equal(parsedUrl.searchParams.get('title'), 'Customer Assistant');
  assert.equal(parsedUrl.searchParams.get('greeting'), 'Welcome to our platform!');

  // 4. CRITICAL CREDENTIAL LEAKAGE GUARD
  const allSnippetsText = `${scriptSnippet} ${iframeSnippet} ${standaloneUrl}`;
  assert.ok(!allSnippetsText.includes('Authorization'), 'Embed snippets must never include Authorization headers');
  assert.ok(!allSnippetsText.includes('Bearer'), 'Embed snippets must never include Bearer tokens');
  assert.ok(!allSnippetsText.includes('localStorage'), 'Embed snippets must never reference client token storage');
  assert.ok(!allSnippetsText.includes('meridian_access_token'), 'Embed snippets must never leak access tokens');

  // 5. EXPLICIT PREVIEW-ONLY LABELING
  assert.ok(scriptSnippet.includes('PREVIEW ONLY'), 'Script snippet must clearly declare PREVIEW ONLY');
  assert.ok(iframeSnippet.includes('PREVIEW ONLY'), 'Iframe snippet must clearly declare PREVIEW ONLY');
});

// ─── 6. Multi-Agent Settings Storage Isolation ─────────────────────
test('saveDraftPublishSettings and getStoredPublishSettings isolate agents', () => {
  // Setup mock localStorage in Node.js test environment if absent
  if (typeof globalThis.localStorage === 'undefined') {
    const store = new Map();
    globalThis.localStorage = {
      getItem: (k) => store.get(k) || null,
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: (k) => store.delete(k),
      clear: () => store.clear(),
    };
  }

  const agent1Id = 'agent_alpha_1';
  const agent2Id = 'agent_beta_2';

  saveDraftPublishSettings(agent1Id, {
    agentTitle: 'Agent Alpha Custom Title',
    primaryColor: '#059669',
  });

  saveDraftPublishSettings(agent2Id, {
    agentTitle: 'Agent Beta Custom Title',
    primaryColor: '#E11D48',
  });

  const agent1Loaded = getStoredPublishSettings(agent1Id);
  const agent2Loaded = getStoredPublishSettings(agent2Id);

  assert.equal(agent1Loaded.agentTitle, 'Agent Alpha Custom Title');
  assert.equal(agent1Loaded.primaryColor, '#059669');

  assert.equal(agent2Loaded.agentTitle, 'Agent Beta Custom Title');
  assert.equal(agent2Loaded.primaryColor, '#E11D48');

  // Overwriting agent1 must not affect agent2
  saveDraftPublishSettings(agent1Id, {
    agentTitle: 'Agent Alpha Overwritten',
    primaryColor: '#7C3AED',
  });

  assert.equal(getStoredPublishSettings(agent1Id).agentTitle, 'Agent Alpha Overwritten');
  assert.equal(getStoredPublishSettings(agent2Id).agentTitle, 'Agent Beta Custom Title');
  assert.equal(getStoredPublishSettings(agent2Id).primaryColor, '#E11D48');
});

// ─── 7. Mock Preview Isolation ─────────────────────────────────────
test('MOCK_PREVIEW_MESSAGES are defined and isolated from production', () => {
  assert.ok(Array.isArray(MOCK_PREVIEW_MESSAGES));
  assert.ok(MOCK_PREVIEW_MESSAGES.length >= 2);
  MOCK_PREVIEW_MESSAGES.forEach((msg) => {
    assert.ok(msg.role === 'assistant' || msg.role === 'user');
    assert.ok(typeof msg.text === 'string' && msg.text.length > 0);
  });
});

console.log(`\nAll ${passed}/${total} Agent Publishing UI & Embed tests passed successfully.\n`);
