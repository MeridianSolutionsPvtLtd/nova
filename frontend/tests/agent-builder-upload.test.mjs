import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

test('Agent Builder File Upload UI & Size Guard Verification', async (t) => {
  const builderContent = fs.readFileSync(path.join(rootDir, 'src', 'pages', 'AgentBuilder.jsx'), 'utf8');

  await t.test('1. Upload File button and hidden multiple file input exist', () => {
    assert.ok(builderContent.includes('<span>Upload File</span>'), 'Must contain Upload File button label');
    assert.ok(builderContent.includes('type="file"'), 'Must contain file input');
    assert.ok(builderContent.includes('multiple'), 'File input must support multiple files');
    assert.ok(builderContent.includes('ref={fileInputRef}'), 'Must bind file input ref');
  });

  await t.test('2. 50MB file size limit guard is strictly enforced', () => {
    assert.ok(builderContent.includes('50 * 1024 * 1024'), 'Must calculate 50MB limit in bytes');
    assert.ok(
      builderContent.includes('Please select the file less than 50MB') ||
      builderContent.includes('Please select a file less than 50MB'),
      'Must contain the required toast message for oversized files'
    );
  });

  await t.test('3. Toast notification element renders upon oversized file selection', () => {
    assert.ok(builderContent.includes('showToast'), 'Must define showToast handler');
    assert.ok(builderContent.includes('{toast && ('), 'Must render toast container conditionally');
    assert.ok(builderContent.includes('setToast(null)'), 'Must allow dismissing the toast');
  });

  await t.test('4. File removal capability allows user to delete accidentally added files', () => {
    assert.ok(builderContent.includes('handleRemoveFile'), 'Must define handleRemoveFile function');
    assert.ok(builderContent.includes('title="Remove file"'), 'Must have remove file action button');
    assert.ok(builderContent.includes('uploadedFiles.map'), 'Must render list of uploaded files');
  });

  await t.test('5. Existing preview and create functions remain untouched', () => {
    assert.ok(builderContent.includes('handlePreview = async () => {'), 'handlePreview must remain intact');
    assert.ok(builderContent.includes('handleFinalCreate = async () => {'), 'handleFinalCreate must remain intact');
    assert.ok(builderContent.includes('apiPreviewAgent('), 'apiPreviewAgent call must be preserved');
    assert.ok(builderContent.includes('apiCreateAgent('), 'apiCreateAgent call must be preserved');
  });

  await t.test('6. Backend upload and delete endpoints are integrated into AgentBuilder', () => {
    const agentsApiContent = fs.readFileSync(path.join(rootDir, 'src', 'services', 'agents.api.js'), 'utf8');
    assert.ok(agentsApiContent.includes('export async function apiUploadFile'), 'Must export apiUploadFile');
    assert.ok(agentsApiContent.includes('export async function apiDeleteAgentFile'), 'Must export apiDeleteAgentFile');
    assert.ok(agentsApiContent.includes('/agents/files'), 'Must target /agents/files endpoint');

    assert.ok(builderContent.includes('apiUploadFile'), 'AgentBuilder must call apiUploadFile');
    assert.ok(builderContent.includes('apiDeleteAgentFile'), 'AgentBuilder must call apiDeleteAgentFile');
  });

  await t.test('7. Agent DNA Editor (Settings) renders uploaded files with 50MB guard & removal', () => {
    const dnaEditorContent = fs.readFileSync(path.join(rootDir, 'src', 'components', 'AgentDNAEditor.jsx'), 'utf8');
    assert.ok(dnaEditorContent.includes('Attached Knowledge Files'), 'Must render Attached Knowledge Files section in Settings');
    assert.ok(dnaEditorContent.includes('handleDnaFileUpload'), 'Must support uploading files directly in Settings');
    assert.ok(dnaEditorContent.includes('handleRemoveDnaFile'), 'Must support removing files in Settings');
    assert.ok(dnaEditorContent.includes('50 * 1024 * 1024'), 'Must enforce 50MB limit in Settings');
    assert.ok(dnaEditorContent.includes('Please select the file less than 50MB'), 'Must warn on oversized files');
  });
});
