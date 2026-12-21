import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

test('Documentation Page Contract & Asset Verification', async (t) => {
  await t.test('1. Documentation asset exists in public directory with valid non-zero size', () => {
    const docxPath = path.join(rootDir, 'public', 'Nova_User_Guide.docx');

    assert.ok(fs.existsSync(docxPath), 'public/Nova_User_Guide.docx must exist');

    const docxStats = fs.statSync(docxPath);
    assert.ok(docxStats.size > 10000, `DOCX size must be > 10KB, got ${docxStats.size}`);
  });

  await t.test('2. MainLayout integrates Documentation in navLinks and mobile menu without breaking existing links', () => {
    const layoutContent = fs.readFileSync(path.join(rootDir, 'src', 'layouts', 'MainLayout.jsx'), 'utf8');

    assert.ok(layoutContent.includes("label: 'Documentation'"), 'navLinks must include Documentation item');
    assert.ok(layoutContent.includes("href: '/documentation'"), 'Documentation item must link to /documentation');

    // Verify existing nav items remain intact
    assert.ok(layoutContent.includes("label: 'Services'"), 'Services nav item must be preserved');
    assert.ok(layoutContent.includes("label: 'About'"), 'About nav item must be preserved');
    assert.ok(layoutContent.includes("label: 'Contact'"), 'Contact nav item must be preserved');

    // Verify footer link
    assert.ok(layoutContent.includes('to="/documentation"'), 'Footer must contain link to /documentation');
    assert.ok(layoutContent.includes('Nova_User_Guide.docx'), 'Footer must contain link to Nova_User_Guide.docx');
  });

  await t.test('3. App.jsx registers the /documentation route with MainLayout', () => {
    const appContent = fs.readFileSync(path.join(rootDir, 'src', 'App.jsx'), 'utf8');

    assert.ok(appContent.includes("import DocumentationPage from './pages/DocumentationPage';"), 'App.jsx must import DocumentationPage');
    assert.ok(appContent.includes('<Route path="/documentation" element={<MainLayout><DocumentationPage /></MainLayout>} />'), 'App.jsx must route /documentation to DocumentationPage in MainLayout');
  });

  await t.test('4. DocumentationPage includes all required sections, terminology, and DOCX download buttons', () => {
    const docPageContent = fs.readFileSync(path.join(rootDir, 'src', 'pages', 'DocumentationPage.jsx'), 'utf8');

    // Hero Section
    assert.ok(docPageContent.includes('AI Nova'), 'Must feature AI Nova title');
    assert.ok(docPageContent.includes('Documentation'), 'Must feature Documentation heading');
    assert.ok(docPageContent.includes('href="/Nova_User_Guide.docx"'), 'Hero must link to /Nova_User_Guide.docx');
    assert.ok(docPageContent.includes('download="Nova_User_Guide.docx"'), 'Hero button must set download attribute');

    // Product Overview
    assert.ok(docPageContent.includes('What is Meridian AI Nova?'), 'Must have Product Overview heading');
    assert.ok(docPageContent.includes('Primary Purpose'), 'Must explain Primary Purpose');
    assert.ok(docPageContent.includes('Problems It Solves'), 'Must explain Problems It Solves');
    assert.ok(docPageContent.includes('Organizational Benefits'), 'Must explain Organizational Benefits');
    assert.ok(docPageContent.includes('Knowledge Worker'), 'Must include role matrix for Knowledge Worker');
    assert.ok(docPageContent.includes('Agent Builder'), 'Must include role matrix for Agent Builder');
    assert.ok(docPageContent.includes('Approver / Operator'), 'Must include role matrix for Approver');
    assert.ok(docPageContent.includes('Administrator'), 'Must include role matrix for Administrator');

    // Key Features with required 4-part structure
    assert.ok(docPageContent.includes('Major AI Nova Features'), 'Must feature Major Features section');
    assert.ok(docPageContent.includes('What it does:'), 'Must explain What it does');
    assert.ok(docPageContent.includes('Why it matters:'), 'Must explain Why it matters');
    assert.ok(docPageContent.includes('How it works:'), 'Must explain How it works');
    assert.ok(docPageContent.includes('Practical Example:'), 'Must provide Practical Example');

    // Detailed Modules (Chats, DNA, Governance, Integrations, Publishing)
    assert.ok(docPageContent.includes('Chats Workspace Anatomy'), 'Must include Chats workspace details');
    assert.ok(docPageContent.includes('Fine-Tuning the Agent DNA'), 'Must include Agent DNA parameters');
    assert.ok(docPageContent.includes('Flight Plan Approval Card'), 'Must include Flight Plan approval card');
    assert.ok(docPageContent.includes('Tool Approval Card'), 'Must include Tool Approval card');
    assert.ok(docPageContent.includes('Universal Integrations &amp; MCP Protocol'), 'Must include MCP details');
    assert.ok(docPageContent.includes('Publishing Agents as Interactive Web Widgets'), 'Must include widget publishing details');

    // Use Cases
    assert.ok(docPageContent.includes('Real-World Enterprise Use Cases'), 'Must include Use Cases section');
    assert.ok(docPageContent.includes('Automated Vendor Contract &amp; Compliance Audit'), 'Must include Contract Review use case');
    assert.ok(docPageContent.includes('Multi-Source Document Synthesis'), 'Must include Research use case');

    // Getting Started
    assert.ok(docPageContent.includes('Step-by-Step Getting Started'), 'Must include Getting Started tutorial');
    assert.ok(docPageContent.includes('Create Your Account & Sign In'), 'Must include Step 1');
    assert.ok(docPageContent.includes('Start Chatting with Your Documents'), 'Must include Step 2');
    assert.ok(docPageContent.includes('Build a Custom Agent Blueprint'), 'Must include Step 3');

    // Troubleshooting & Reference
    assert.ok(docPageContent.includes('Troubleshooting Common Scenarios'), 'Must include Troubleshooting table');
    assert.ok(docPageContent.includes('Quick Reference Shortcuts'), 'Must include Keyboard shortcuts');

    // Final CTA
    assert.ok(docPageContent.includes('Ready to Put AI Nova to Work for Your Enterprise?'), 'Must include Final CTA section');
  });
});
