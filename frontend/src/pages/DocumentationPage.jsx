import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  FileText, Download, CheckCircle2, ArrowRight, Bot, Sparkles, ShieldCheck,
  Terminal, Sliders, Eye, Workflow, Cpu, Layers, Globe, Laptop, BookOpen,
  HelpCircle, Check, ChevronRight, AlertCircle, Key, FileDown, Search,
  Compass, Zap, Clock, Lock, RefreshCw, FileCode, Layout, MessageSquare,
  Paperclip, Pin, List, UserCheck, ShieldAlert, Shield, Play
} from 'lucide-react';
import Button from '../components/Button';
import Card from '../components/Card';
import Badge from '../components/Badge';

export default function DocumentationPage() {
  const [activeTab, setActiveTab] = useState('chats');
  const [copiedSnippet, setCopiedSnippet] = useState(false);

  const handleCopySnippet = (text) => {
    navigator.clipboard.writeText(text);
    setCopiedSnippet(true);
    setTimeout(() => setCopiedSnippet(false), 2000);
  };

  const scrollToAnchor = (id) => {
    const el = document.getElementById(id);
    if (el) {
      const offset = 80;
      const bodyRect = document.body.getBoundingClientRect().top;
      const elementRect = el.getBoundingClientRect().top;
      const elementPosition = elementRect - bodyRect;
      const offsetPosition = elementPosition - offset;
      window.scrollTo({
        top: offsetPosition,
        behavior: 'smooth'
      });
    }
  };

  return (
    <div className="bg-canvas min-h-screen text-text-primary">
      {/* ─── A. HERO / PAGE HEADER ────────────────────────────────────────── */}
      <section className="relative pt-10 pb-14 sm:pt-14 sm:pb-20 bg-surface-subtle border-b border-border overflow-hidden">
        {/* Subtle background glow */}
        <div className="absolute top-0 right-1/4 w-96 h-96 bg-primary/10 rounded-full blur-3xl pointer-events-none -z-10" />
        <div className="absolute bottom-0 left-1/4 w-80 h-80 bg-secondary/10 rounded-full blur-3xl pointer-events-none -z-10" />

        <div className="section-container relative">
          <div className="max-w-4xl mx-auto text-center space-y-6 animate-in fade-in duration-500">
            {/* Tag Badge */}
            <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-surface border border-primary/20 shadow-xs">
              <Sparkles size={14} className="text-primary" />
              <span className="text-xs font-semibold text-primary">Official Documentation &amp; User Guide v1.0</span>
              <span className="w-1.5 h-1.5 rounded-full bg-primary/40" />
              <span className="text-xs text-text-muted">Meridian Nova</span>
            </div>

            {/* Main Title */}
            <h1 className="text-4xl sm:text-5xl lg:text-6xl font-bold text-text-primary tracking-tight leading-[1.15]">
              AI Nova <span className="text-primary">Documentation</span> &amp; Knowledge Base
            </h1>

            {/* Engaging Subtitle */}
            <p className="text-base sm:text-lg lg:text-xl text-text-secondary max-w-3xl mx-auto leading-relaxed">
              Explore how Nova unifies conversational Document Management with an autonomous AI agent workspace.
              Learn how to query complex files, build multi-role agents with Agent DNA, orchestrate tools safely with Human-in-the-Loop governance, and publish web widgets.
            </p>

            {/* Hero CTAs */}
            <div className="pt-2 flex flex-col sm:flex-row items-center justify-center gap-4">
              <button
                onClick={() => scrollToAnchor('getting-started')}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-xl bg-surface border border-border text-text-primary font-semibold text-sm hover:bg-surface-subtle hover:border-primary/40 shadow-xs transition-all duration-200 cursor-pointer"
              >
                <BookOpen size={17} className="text-primary" />
                <span>Quick Start Guide</span>
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* ─── STICKY ON-PAGE NAVIGATION TABS ────────────────────────────────── */}
      <nav className="sticky top-16 z-40 bg-surface/95 backdrop-blur-md border-b border-border shadow-2xs" aria-label="Documentation sections">
        <div className="section-container flex items-center justify-between overflow-x-auto py-2.5 gap-2 scrollbar-none">
          <div className="flex items-center gap-1 sm:gap-2">
            {[
              { id: 'overview', label: 'Product Overview' },
              { id: 'key-features', label: 'Key Features' },
              { id: 'detailed-modules', label: 'Deep Dives' },
              { id: 'use-cases', label: 'Use Cases' },
              { id: 'getting-started', label: 'Getting Started' },
              { id: 'faq', label: 'FAQ & Reference' },
            ].map((tab) => (
              <button
                key={tab.id}
                onClick={() => scrollToAnchor(tab.id)}
                className="px-3 py-1.5 text-xs sm:text-sm font-medium rounded-lg text-text-secondary hover:text-primary hover:bg-surface-subtle transition-colors whitespace-nowrap cursor-pointer"
              >
                {tab.label}
              </button>
            ))}
          </div>

          <a
            href="/Nova_User_Guide.docx"
            download="Nova_User_Guide.docx"
            className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-primary bg-primary-light hover:bg-primary-subtle rounded-lg transition-colors border border-primary/20 shrink-0 cursor-pointer"
            title="Download DOCX User Guide"
          >
            <Download size={13} />
            <span>Download DOCX</span>
          </a>
        </div>
      </nav>

      {/* ─── B. PRODUCT OVERVIEW ─────────────────────────────────────────── */}
      <section id="overview" className="py-16 sm:py-20 border-b border-border">
        <div className="section-container space-y-12">
          {/* Section Header */}
          <div className="max-w-3xl space-y-3">
            <Badge variant="primary">Section 1: Architecture &amp; Fundamentals</Badge>
            <h2 className="text-3xl sm:text-4xl font-bold text-text-primary tracking-tight">
              What is Meridian AI Nova?
            </h2>
            <p className="text-text-secondary text-base sm:text-lg leading-relaxed">
              Nova is Meridian’s unified conversational <strong>Document Management System (DMS)</strong> and <strong>autonomous AI agent workspace</strong>.
              It allows modern organizations to bridge the divide between static document stores and active, automated execution.
            </p>
          </div>

          {/* 3 Pillars Grid: Purpose, Problem, Benefits */}
          <div className="grid md:grid-cols-3 gap-6">
            {/* Primary Purpose */}
            <Card className="flex flex-col justify-between border-t-4 border-t-primary">
              <div className="space-y-3">
                <div className="w-10 h-10 rounded-lg bg-primary-light text-primary flex items-center justify-center font-bold">
                  <Compass size={20} />
                </div>
                <h3 className="text-xl font-bold text-text-primary">Primary Purpose</h3>
                <p className="text-sm text-text-secondary leading-relaxed">
                  Provide a singular platform where teams can interrogate documents, build autonomous agent crews with natural language, and deploy them across internal and customer-facing workflows with total governance.
                </p>
              </div>
              <div className="mt-5 pt-4 border-t border-border-subtle text-xs text-primary font-semibold flex items-center gap-1">
                <span>Natural Language to Multi-Agent Crew</span>
                <ChevronRight size={14} />
              </div>
            </Card>

            {/* Problems It Solves */}
            <Card className="flex flex-col justify-between border-t-4 border-t-secondary">
              <div className="space-y-3">
                <div className="w-10 h-10 rounded-lg bg-secondary-light text-secondary flex items-center justify-center font-bold">
                  <ShieldAlert size={20} />
                </div>
                <h3 className="text-xl font-bold text-text-primary">Problems It Solves</h3>
                <ul className="text-sm text-text-secondary space-y-2 leading-relaxed">
                  <li className="flex items-start gap-2">
                    <CheckCircle2 size={15} className="text-secondary shrink-0 mt-0.5" />
                    <span><strong>Document Silos:</strong> Unlocks insights trapped in contracts, SOWs, and policies without manual reading.</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <CheckCircle2 size={15} className="text-secondary shrink-0 mt-0.5" />
                    <span><strong>The Execution Gap:</strong> Moves past generic Q&amp;A by letting agents run tools and produce verified artifacts.</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <CheckCircle2 size={15} className="text-secondary shrink-0 mt-0.5" />
                    <span><strong>Unchecked AI Risk:</strong> Eliminates hallucinations and unauthorized actions via Flight Plan approvals.</span>
                  </li>
                </ul>
              </div>
              <div className="mt-5 pt-4 border-t border-border-subtle text-xs text-secondary font-semibold flex items-center gap-1">
                <span>Enterprise Governance Built-In</span>
                <ChevronRight size={14} />
              </div>
            </Card>

            {/* How It Benefits Organizations */}
            <Card className="flex flex-col justify-between border-t-4 border-t-purple-600">
              <div className="space-y-3">
                <div className="w-10 h-10 rounded-lg bg-purple-50 text-purple-600 flex items-center justify-center font-bold">
                  <Zap size={20} />
                </div>
                <h3 className="text-xl font-bold text-text-primary">Organizational Benefits</h3>
                <ul className="text-sm text-text-secondary space-y-2 leading-relaxed">
                  <li className="flex items-start gap-2">
                    <CheckCircle2 size={15} className="text-purple-600 shrink-0 mt-0.5" />
                    <span><strong>Rapid Time-to-Value:</strong> Generate full agent blueprints with specialized crew roles in under 2 minutes.</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <CheckCircle2 size={15} className="text-purple-600 shrink-0 mt-0.5" />
                    <span><strong>Auditability:</strong> Real-time Live Mission Trace logs every step, tool invocation, and decision point.</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <CheckCircle2 size={15} className="text-purple-600 shrink-0 mt-0.5" />
                    <span><strong>Omnichannel Reach:</strong> Deploy agents to desktop, website widgets, or standalone cloud instances.</span>
                  </li>
                </ul>
              </div>
              <div className="mt-5 pt-4 border-t border-border-subtle text-xs text-purple-600 font-semibold flex items-center gap-1">
                <span>Scalable Across Departments</span>
                <ChevronRight size={14} />
              </div>
            </Card>
          </div>

          {/* User Guide Audience Matrix Table */}
          <div className="space-y-4">
            <h3 className="text-lg font-bold text-text-primary flex items-center gap-2">
              <UserCheck size={18} className="text-primary" />
              <span>Audience &amp; Role Breakdown</span>
            </h3>
            <div className="overflow-x-auto rounded-xl border border-border">
              <table className="w-full text-left text-sm border-collapse">
                <thead>
                  <tr className="bg-surface-subtle border-b border-border text-text-secondary font-semibold text-xs uppercase tracking-wider">
                    <th className="py-3 px-4">Role</th>
                    <th className="py-3 px-4">Typical Responsibilities</th>
                    <th className="py-3 px-4">Primary Workspaces</th>
                    <th className="py-3 px-4">Key Value Delivered</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border text-text-primary">
                  <tr className="hover:bg-surface-subtle/50 transition-colors">
                    <td className="py-3 px-4 font-semibold text-primary">Knowledge Worker</td>
                    <td className="py-3 px-4">Chat with documents, query payment terms, summarize contracts, draft emails</td>
                    <td className="py-3 px-4"><Badge variant="default">Chats</Badge></td>
                    <td className="py-3 px-4 text-text-secondary">Instant extraction from PDF, DOCX, and TXT without manual reading</td>
                  </tr>
                  <tr className="hover:bg-surface-subtle/50 transition-colors">
                    <td className="py-3 px-4 font-semibold text-primary">Agent Builder</td>
                    <td className="py-3 px-4">Create agents, tune Agent DNA, configure crew roles, bind MCP tools</td>
                    <td className="py-3 px-4"><Badge variant="default">Builder &amp; Catalog</Badge></td>
                    <td className="py-3 px-4 text-text-secondary">Zero-code multi-role agent orchestration in minutes</td>
                  </tr>
                  <tr className="hover:bg-surface-subtle/50 transition-colors">
                    <td className="py-3 px-4 font-semibold text-primary">Approver / Operator</td>
                    <td className="py-3 px-4">Review multi-step Flight Plans, approve/reject high-risk tool execution</td>
                    <td className="py-3 px-4"><Badge variant="default">Command Center</Badge></td>
                    <td className="py-3 px-4 text-text-secondary">Complete human oversight before mutations occur</td>
                  </tr>
                  <tr className="hover:bg-surface-subtle/50 transition-colors">
                    <td className="py-3 px-4 font-semibold text-primary">Administrator</td>
                    <td className="py-3 px-4">Publish website widgets, rotate access tokens, manage credentials, export apps</td>
                    <td className="py-3 px-4"><Badge variant="default">Integrations &amp; Settings</Badge></td>
                    <td className="py-3 px-4 text-text-secondary">Enterprise-grade security, rate-limiting, and distribution control</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </section>

      {/* ─── C. KEY FEATURES ────────────────────────────────────────────── */}
      <section id="key-features" className="py-16 sm:py-20 border-b border-border bg-surface-subtle/40">
        <div className="section-container space-y-12">
          {/* Section Header */}
          <div className="max-w-3xl space-y-3">
            <Badge variant="primary">Section 2: Platform Capabilities</Badge>
            <h2 className="text-3xl sm:text-4xl font-bold text-text-primary tracking-tight">
              Major AI Nova Features
            </h2>
            <p className="text-text-secondary text-base sm:text-lg leading-relaxed">
              Every feature in Nova is engineered to give enterprises maximum power with absolute visibility and safety.
              Below is an in-depth breakdown of what each capability does, why it matters, how it works, and a real-world example.
            </p>
          </div>

          {/* Feature Cards Grid (8 Cards) */}
          <div className="grid md:grid-cols-2 gap-6">
            {/* Feature 1: Chats & Document Intelligence */}
            <Card className="flex flex-col justify-between hover:border-primary/50">
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <div className="w-10 h-10 rounded-lg bg-primary-light text-primary flex items-center justify-center font-bold">
                    <MessageSquare size={20} />
                  </div>
                  <Badge variant="primary">Chats Workspace</Badge>
                </div>

                <h3 className="text-xl font-bold text-text-primary">1. Conversational Document Management</h3>

                <div className="space-y-3 text-sm text-text-secondary leading-relaxed">
                  <div>
                    <strong className="text-text-primary">What it does:</strong> Allows users to upload documents (PDF, DOCX, TXT) and have interactive, context-aware conversations directly with the content.
                  </div>
                  <div>
                    <strong className="text-text-primary">Why it matters:</strong> Replaces hours of manual searching and contract reading with immediate, high-fidelity answers and summaries.
                  </div>
                  <div>
                    <strong className="text-text-primary">How it works:</strong> Drag and drop files into the Composer. Nova extracts text, displays an attachment chip with extraction progress, and maintains conversational memory across recent messages.
                  </div>
                  <div className="p-3 bg-surface-subtle rounded-lg border border-border text-xs">
                    <span className="font-semibold text-primary">Practical Example:</span> Uploading a 60-page Master Services Agreement and prompting: <em>“Extract all milestone payment dates, penalty clauses, and SLA terms into a structured table.”</em>
                  </div>
                </div>
              </div>
            </Card>

            {/* Feature 2: Natural Language Agent Builder */}
            <Card className="flex flex-col justify-between hover:border-primary/50">
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <div className="w-10 h-10 rounded-lg bg-secondary-light text-secondary flex items-center justify-center font-bold">
                    <Bot size={20} />
                  </div>
                  <Badge variant="secondary">Builder</Badge>
                </div>

                <h3 className="text-xl font-bold text-text-primary">2. Natural Language Agent Builder</h3>

                <div className="space-y-3 text-sm text-text-secondary leading-relaxed">
                  <div>
                    <strong className="text-text-primary">What it does:</strong> Generates multi-role autonomous agent blueprints from plain-English descriptions of what the agent needs to accomplish.
                  </div>
                  <div>
                    <strong className="text-text-primary">Why it matters:</strong> Empowers non-developers and domain experts to construct sophisticated AI agents without coding complex orchestration logic.
                  </div>
                  <div>
                    <strong className="text-text-primary">How it works:</strong> Open Builder, type a plain-language mission statement (e.g., “Review vendor contracts and flag compliance risks”), click Preview to auto-generate crew roles and tools, and save to Catalog.
                  </div>
                  <div className="p-3 bg-surface-subtle rounded-lg border border-border text-xs">
                    <span className="font-semibold text-secondary">Practical Example:</span> An HR manager typing <em>“Analyze job descriptions against internal grading standards and generate interview scorecards”</em> instantly receives a ready-to-run 2-role crew.
                  </div>
                </div>
              </div>
            </Card>

            {/* Feature 3: Agent DNA Tuning Engine */}
            <Card className="flex flex-col justify-between hover:border-primary/50">
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <div className="w-10 h-10 rounded-lg bg-purple-50 text-purple-600 flex items-center justify-center font-bold">
                    <Sliders size={20} />
                  </div>
                  <Badge variant="default">DNA Editor</Badge>
                </div>

                <h3 className="text-xl font-bold text-text-primary">3. Agent DNA Configuration Engine</h3>

                <div className="space-y-3 text-sm text-text-secondary leading-relaxed">
                  <div>
                    <strong className="text-text-primary">What it does:</strong> Provides fine-grained architectural control over instructions, specialist crew roles, tool assignments, execution policies, and output validation.
                  </div>
                  <div>
                    <strong className="text-text-primary">Why it matters:</strong> Ensures enterprise agents operate within strict guardrails, maintain consistent tone, and never exceed allowed execution budgets.
                  </div>
                  <div>
                    <strong className="text-text-primary">How it works:</strong> In the DNA Editor, configure the System Prompt, assign sub-agent crew responsibilities, specify risk ratings for tools, set max execution steps, and define required output checklists.
                  </div>
                  <div className="p-3 bg-surface-subtle rounded-lg border border-border text-xs">
                    <span className="font-semibold text-purple-600">Practical Example:</span> Designating a tool modifying database records as <em>“require approval”</em> with High Risk, while bounding execution to a maximum of 10 steps.
                  </div>
                </div>
              </div>
            </Card>

            {/* Feature 4: Live Mission Trace & Command Center */}
            <Card className="flex flex-col justify-between hover:border-primary/50">
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <div className="w-10 h-10 rounded-lg bg-amber-50 text-amber-600 flex items-center justify-center font-bold">
                    <Terminal size={20} />
                  </div>
                  <Badge variant="warning">Command Center</Badge>
                </div>

                <h3 className="text-xl font-bold text-text-primary">4. Live Mission Trace &amp; Visual Flow</h3>

                <div className="space-y-3 text-sm text-text-secondary leading-relaxed">
                  <div>
                    <strong className="text-text-primary">What it does:</strong> Offers a real-time observability cockpit displaying agent planning, tool calls, sub-agent handoffs, and downloadable artifacts.
                  </div>
                  <div>
                    <strong className="text-text-primary">Why it matters:</strong> Completely eliminates the "black box" problem of AI, allowing users to verify reasoning steps before taking action.
                  </div>
                  <div>
                    <strong className="text-text-primary">How it works:</strong> As an agent runs in Chat, the Live Mission Trace panel streams thought chains in real-time, the Collaboration Flow canvas illustrates delegation, and artifact cards render CSVs, charts, and JSON.
                  </div>
                  <div className="p-3 bg-surface-subtle rounded-lg border border-border text-xs">
                    <span className="font-semibold text-amber-700">Practical Example:</span> Watching a Financial Analyst agent delegate currency conversions to a sub-agent, pull live rates, and generate a downloadable CSV artifact with charts.
                  </div>
                </div>
              </div>
            </Card>

            {/* Feature 5: Human-in-the-Loop Governance */}
            <Card className="flex flex-col justify-between hover:border-primary/50">
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <div className="w-10 h-10 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center font-bold">
                    <ShieldCheck size={20} />
                  </div>
                  <Badge variant="success">Governance</Badge>
                </div>

                <h3 className="text-xl font-bold text-text-primary">5. Human-in-the-Loop Approval Gates</h3>

                <div className="space-y-3 text-sm text-text-secondary leading-relaxed">
                  <div>
                    <strong className="text-text-primary">What it does:</strong> Pauses agent execution for human sign-off on multi-step plans (**Flight Plan Approval**) or before executing sensitive external actions (**Tool Approval**).
                  </div>
                  <div>
                    <strong className="text-text-primary">Why it matters:</strong> Guarantees that no unauthorized external API calls or document modifications occur without explicit human verification.
                  </div>
                  <div>
                    <strong className="text-text-primary">How it works:</strong> Nova renders interactive decision cards showing every planned step or tool parameters, risk level, and expiration timer. Operators click Yes (Approve) or No (Reject).
                  </div>
                  <div className="p-3 bg-surface-subtle rounded-lg border border-border text-xs">
                    <span className="font-semibold text-emerald-700">Practical Example:</span> An agent attempting to send an external client notification pauses with a 5-minute countdown card displaying recipient, subject, and payload for operator approval.
                  </div>
                </div>
              </div>
            </Card>

            {/* Feature 6: Universal MCP Integrations */}
            <Card className="flex flex-col justify-between hover:border-primary/50">
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <div className="w-10 h-10 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center font-bold">
                    <Workflow size={20} />
                  </div>
                  <Badge variant="info">Integrations</Badge>
                </div>

                <h3 className="text-xl font-bold text-text-primary">6. Universal MCP Integrations</h3>

                <div className="space-y-3 text-sm text-text-secondary leading-relaxed">
                  <div>
                    <strong className="text-text-primary">What it does:</strong> Connects Nova to enterprise apps and Model Context Protocol (MCP) servers, granting agents secure tool capabilities across existing software.
                  </div>
                  <div>
                    <strong className="text-text-primary">Why it matters:</strong> Gives agents real-world leverage to interact with tools like GitHub, Notion, Google Drive, and custom internal APIs without custom glue code.
                  </div>
                  <div>
                    <strong className="text-text-primary">How it works:</strong> Navigate to Integrations, choose a pre-built template, connect via OAuth or API key, select allowed tool permissions, and assign the connection to agents in Builder.
                  </div>
                  <div className="p-3 bg-surface-subtle rounded-lg border border-border text-xs">
                    <span className="font-semibold text-blue-700">Practical Example:</span> Connecting Notion via OAuth, selecting <em>“read_database”</em> and <em>“create_page”</em> permissions, enabling a Documentation Agent to synchronize meeting notes automatically.
                  </div>
                </div>
              </div>
            </Card>

            {/* Feature 7: 1-Click Website Widget Publishing */}
            <Card className="flex flex-col justify-between hover:border-primary/50">
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <div className="w-10 h-10 rounded-lg bg-pink-50 text-pink-600 flex items-center justify-center font-bold">
                    <Globe size={20} />
                  </div>
                  <Badge variant="primary">Publishing</Badge>
                </div>

                <h3 className="text-xl font-bold text-text-primary">7. 1-Click Website Widget Publishing</h3>

                <div className="space-y-3 text-sm text-text-secondary leading-relaxed">
                  <div>
                    <strong className="text-text-primary">What it does:</strong> Converts any custom agent into an embeddable, interactive chat widget that can be placed on any external website in seconds.
                  </div>
                  <div>
                    <strong className="text-text-primary">Why it matters:</strong> Delivers instant customer-facing AI assistance without maintaining frontend chat infrastructure or exposing internal API keys.
                  </div>
                  <div>
                    <strong className="text-text-primary">How it works:</strong> Open an agent, click Publish, customize theme colors and launcher positions, set rate limits, and copy the embed code snippet (script loader, iframe, or direct URL).
                  </div>
                  <div className="p-3 bg-surface-subtle rounded-lg border border-border text-xs">
                    <span className="font-semibold text-pink-700">Practical Example:</span> Publishing an IT Helpdesk Agent with Meridian Violet branding, embedded into the company intranet with token rotation for security.
                  </div>
                </div>
              </div>
            </Card>

            {/* Feature 8: Portable Export & Native Desktop App */}
            <Card className="flex flex-col justify-between hover:border-primary/50">
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <div className="w-10 h-10 rounded-lg bg-slate-100 text-slate-700 flex items-center justify-center font-bold">
                    <Laptop size={20} />
                  </div>
                  <Badge variant="default">Distribution</Badge>
                </div>

                <h3 className="text-xl font-bold text-text-primary">8. Portable Export &amp; Windows Desktop Client</h3>

                <div className="space-y-3 text-sm text-text-secondary leading-relaxed">
                  <div>
                    <strong className="text-text-primary">What it does:</strong> Allows agents to be exported as blueprints, ZIP bundles, or packaged Windows desktop applications for dedicated local use.
                  </div>
                  <div>
                    <strong className="text-text-primary">Why it matters:</strong> Gives users the flexibility to work within a native OS window with dedicated hotkeys, away from browser tab clutter.
                  </div>
                  <div>
                    <strong className="text-text-primary">How it works:</strong> Select Export in the Command Center, download the Windows installer, launch the app, sign in with standard Nova credentials, and interact directly.
                  </div>
                  <div className="p-3 bg-surface-subtle rounded-lg border border-border text-xs">
                    <span className="font-semibold text-slate-800">Practical Example:</span> An executive running a dedicated Contract Auditor desktop app on their Windows laptop, pinned directly to their taskbar for instant access.
                  </div>
                </div>
              </div>
            </Card>
          </div>
        </div>
      </section>

      {/* ─── D. DETAILED FEATURE SECTIONS & DEEP DIVES ─────────────────────── */}
      <section id="detailed-modules" className="py-16 sm:py-20 border-b border-border">
        <div className="section-container space-y-12">
          {/* Section Header */}
          <div className="max-w-3xl space-y-3">
            <Badge variant="primary">Section 3: Deep Dives &amp; Architecture</Badge>
            <h2 className="text-3xl sm:text-4xl font-bold text-text-primary tracking-tight">
              Interactive Architectural Deep Dives
            </h2>
            <p className="text-text-secondary text-base sm:text-lg leading-relaxed">
              Explore the detailed inner workings of Nova’s core modules. Select a module below to inspect layout breakdowns, configuration specifications, and workflows.
            </p>
          </div>

          {/* Module Selector Tabs */}
          <div className="flex items-center gap-2 border-b border-border pb-3 overflow-x-auto scrollbar-none">
            {[
              { id: 'chats', label: '1. Chats Workspace Layout', icon: MessageSquare },
              { id: 'dna', label: '2. Agent DNA Parameters', icon: Sliders },
              { id: 'governance', label: '3. Human-in-the-Loop Cards', icon: ShieldCheck },
              { id: 'integrations', label: '4. MCP Integration Flow', icon: Workflow },
              { id: 'publishing', label: '5. Web Widget Embed', icon: Globe },
            ].map((tab) => {
              const Icon = tab.icon;
              const isSelected = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  onClick={() => setActiveTab(tab.id)}
                  className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-lg text-sm font-semibold transition-all cursor-pointer whitespace-nowrap ${isSelected
                    ? 'bg-primary text-white shadow-xs'
                    : 'text-text-secondary hover:text-primary hover:bg-surface-subtle'
                    }`}
                >
                  <Icon size={16} />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          {/* Tab Content Display */}
          <div className="pt-2">
            {/* TAB 1: CHATS WORKSPACE */}
            {activeTab === 'chats' && (
              <div className="grid lg:grid-cols-12 gap-8 items-start animate-in fade-in duration-300">
                <div className="lg:col-span-5 space-y-5">
                  <h3 className="text-2xl font-bold text-text-primary">Chats Workspace Anatomy</h3>
                  <p className="text-text-secondary text-sm leading-relaxed">
                    The Chats workspace is engineered specifically for everyday document interrogation.
                    It divides the screen into three intuitive, focused zones designed for rapid workflow continuity.
                  </p>

                  <div className="space-y-4">
                    <div className="p-4 rounded-xl border border-border bg-surface-subtle/50 space-y-1">
                      <div className="flex items-center gap-2 font-semibold text-text-primary text-sm">
                        <Pin size={16} className="text-primary" />
                        <span>1. Conversation Rail (Left)</span>
                      </div>
                      <p className="text-xs text-text-secondary">
                        Organizes threads into <strong>Pinned</strong>, <strong>Today</strong>, and <strong>Previous</strong>. Collapsible for distraction-free reading. Supports instant pin, rename, and delete actions.
                      </p>
                    </div>

                    <div className="p-4 rounded-xl border border-border bg-surface-subtle/50 space-y-1">
                      <div className="flex items-center gap-2 font-semibold text-text-primary text-sm">
                        <Layout size={16} className="text-secondary" />
                        <span>2. Message Thread (Centre)</span>
                      </div>
                      <p className="text-xs text-text-secondary">
                        Displays rich Markdown, interactive tables, syntax-highlighted code blocks, and source citations with auto-generated chat titles.
                      </p>
                    </div>

                    <div className="p-4 rounded-xl border border-border bg-surface-subtle/50 space-y-1">
                      <div className="flex items-center gap-2 font-semibold text-text-primary text-sm">
                        <Paperclip size={16} className="text-purple-600" />
                        <span>3. Smart Composer (Bottom)</span>
                      </div>
                      <p className="text-xs text-text-secondary">
                        Input box with multi-file drag-and-drop, upload progress indicators, file size chips, and quick prompt starter chips.
                      </p>
                    </div>
                  </div>
                </div>

                <div className="lg:col-span-7 bg-surface-subtle/80 rounded-2xl border border-border p-6 space-y-6">
                  <div className="flex items-center justify-between pb-3 border-b border-border">
                    <span className="text-xs font-bold text-text-muted uppercase tracking-wider">Verified Starter Prompt Chips</span>
                    <Badge variant="primary">Supported: PDF, DOCX, TXT</Badge>
                  </div>

                  <div className="grid sm:grid-cols-2 gap-3">
                    <div className="p-3.5 bg-surface rounded-xl border border-border/80 shadow-2xs hover:border-primary/40 transition-colors">
                      <p className="text-xs font-semibold text-primary mb-1">Contract Summarization</p>
                      <p className="text-xs text-text-secondary italic">“Summarize this policy document in 5 bullet points with key obligations.”</p>
                    </div>

                    <div className="p-3.5 bg-surface rounded-xl border border-border/80 shadow-2xs hover:border-primary/40 transition-colors">
                      <p className="text-xs font-semibold text-primary mb-1">Professional Drafting</p>
                      <p className="text-xs text-text-secondary italic">“Draft a professional email declining a meeting based on policy section 3.”</p>
                    </div>

                    <div className="p-3.5 bg-surface rounded-xl border border-border/80 shadow-2xs hover:border-primary/40 transition-colors">
                      <p className="text-xs font-semibold text-primary mb-1">Plain Language Translation</p>
                      <p className="text-xs text-text-secondary italic">“Explain this indemnification clause in simple, non-legal terms.”</p>
                    </div>

                    <div className="p-3.5 bg-surface rounded-xl border border-border/80 shadow-2xs hover:border-primary/40 transition-colors">
                      <p className="text-xs font-semibold text-primary mb-1">Table Extraction</p>
                      <p className="text-xs text-text-secondary italic">“Create a table of all deliverables and due dates from the attached SOW.”</p>
                    </div>
                  </div>

                  {/* Interactive Conversation Management Table */}
                  <div className="space-y-2 pt-2">
                    <span className="text-xs font-bold text-text-primary uppercase tracking-wider">Conversation Actions</span>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                      <div className="p-2.5 bg-surface rounded-lg border border-border">
                        <strong className="block text-primary">Pin a chat</strong>
                        <span className="text-text-muted">Moves to top Pinned group</span>
                      </div>
                      <div className="p-2.5 bg-surface rounded-lg border border-border">
                        <strong className="block text-primary">Rename</strong>
                        <span className="text-text-muted">Edit title in 3-dot menu</span>
                      </div>
                      <div className="p-2.5 bg-surface rounded-lg border border-border">
                        <strong className="block text-primary">Delete</strong>
                        <span className="text-text-muted">Remove conversation history</span>
                      </div>
                      <div className="p-2.5 bg-surface rounded-lg border border-border">
                        <strong className="block text-primary">Reopen</strong>
                        <span className="text-text-muted">Click thread in rail to reload</span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* TAB 2: AGENT DNA */}
            {activeTab === 'dna' && (
              <div className="space-y-6 animate-in fade-in duration-300">
                <div className="max-w-3xl space-y-2">
                  <h3 className="text-2xl font-bold text-text-primary">Fine-Tuning the Agent DNA</h3>
                  <p className="text-sm text-text-secondary leading-relaxed">
                    Agent DNA represents the foundational architecture of every custom AI agent in Nova.
                    Accessed via the <strong>DNA Editor</strong>, it governs how agents plan, who they delegate tasks to, and what constraints they must obey.
                  </p>
                </div>

                <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
                  {[
                    {
                      setting: 'System Prompt / Instructions',
                      controls: 'Defines the agent’s core persona, operational scope, tone, behavioral rules, and contextual knowledge.',
                      icon: Terminal,
                      color: 'text-primary'
                    },
                    {
                      setting: 'Crew Roles & Specialization',
                      controls: 'Configures specialized sub-agents and their dedicated responsibilities (e.g. Lead Researcher, Compliance Reviewer).',
                      icon: Bot,
                      color: 'text-secondary'
                    },
                    {
                      setting: 'Tool Registry',
                      controls: 'Assigns built-in tools (file extraction, math) and connected external MCP tools the agent is permitted to invoke.',
                      icon: Cpu,
                      color: 'text-purple-600'
                    },
                    {
                      setting: 'Tool Governance & Risk Level',
                      controls: 'Specifies which tools require mandatory human approval (Low / High risk) before they execute.',
                      icon: ShieldCheck,
                      color: 'text-emerald-600'
                    },
                    {
                      setting: 'Execution Policy',
                      controls: 'Defines step limits and execution timeouts to prevent runaway loops or excessive compute expenditure.',
                      icon: Clock,
                      color: 'text-amber-600'
                    },
                    {
                      setting: 'Output Validation Checklist',
                      controls: 'Enforces a strict verification checklist that the agent’s generated output must satisfy before presentation.',
                      icon: CheckCircle2,
                      color: 'text-blue-600'
                    },
                  ].map((item, idx) => {
                    const Icon = item.icon;
                    return (
                      <div key={idx} className="p-5 bg-surface-subtle/50 rounded-xl border border-border hover:bg-surface hover:shadow-xs transition-all space-y-2.5">
                        <div className="flex items-center gap-2">
                          <Icon size={18} className={item.color} />
                          <h4 className="font-bold text-sm text-text-primary">{item.setting}</h4>
                        </div>
                        <p className="text-xs text-text-secondary leading-relaxed">{item.controls}</p>
                      </div>
                    );
                  })}
                </div>

                <div className="p-4 bg-primary-light/60 rounded-xl border border-primary/20 flex items-start gap-3">
                  <ShieldCheck size={20} className="text-primary shrink-0 mt-0.5" />
                  <div className="text-xs text-text-secondary space-y-1">
                    <span className="font-bold text-primary block">Official Best Practice Guideline:</span>
                    <span>
                      Always mark any tool that modifies documents or interacts with external systems as <em>“require approval”</em>.
                      Nova will automatically halt execution and present a Human-in-the-Loop review card before proceeding.
                    </span>
                  </div>
                </div>
              </div>
            )}

            {/* TAB 3: GOVERNANCE CARDS */}
            {activeTab === 'governance' && (
              <div className="grid lg:grid-cols-2 gap-8 items-start animate-in fade-in duration-300">
                {/* Flight Plan Card */}
                <div className="space-y-4">
                  <div className="flex items-center gap-2">
                    <Workflow size={20} className="text-primary" />
                    <h3 className="text-xl font-bold text-text-primary">1. Flight Plan Approval Card</h3>
                  </div>
                  <p className="text-xs text-text-secondary leading-relaxed">
                    Triggered for multi-step agent plans. The agent pauses completely and presents a structured roadmap of planned actions.
                  </p>

                  <div className="p-5 bg-surface rounded-xl border-2 border-primary/30 shadow-xs space-y-4">
                    <div className="flex items-center justify-between pb-3 border-b border-border">
                      <div className="flex items-center gap-2">
                        <Compass size={16} className="text-primary" />
                        <span className="font-bold text-sm text-text-primary">Proposed Flight Plan</span>
                      </div>
                      <Badge variant="warning">Awaiting Approval</Badge>
                    </div>

                    <div className="space-y-2 text-xs">
                      <div className="flex items-center gap-2 p-2 bg-surface-subtle rounded border border-border-subtle">
                        <span className="w-5 h-5 rounded-full bg-primary text-white flex items-center justify-center font-bold text-[10px]">1</span>
                        <span>Extract legal terms from attached Master_Agreement.pdf</span>
                      </div>
                      <div className="flex items-center gap-2 p-2 bg-surface-subtle rounded border border-border-subtle">
                        <span className="w-5 h-5 rounded-full bg-primary text-white flex items-center justify-center font-bold text-[10px]">2</span>
                        <span>Compare liability thresholds against standard company policy</span>
                      </div>
                      <div className="flex items-center gap-2 p-2 bg-surface-subtle rounded border border-border-subtle">
                        <span className="w-5 h-5 rounded-full bg-primary text-white flex items-center justify-center font-bold text-[10px]">3</span>
                        <span>Synthesize risk summary table &amp; flag high-priority amendments</span>
                      </div>
                    </div>

                    <div className="pt-2 flex items-center gap-3">
                      <button className="flex-1 py-2 px-3 bg-emerald-600 text-white rounded-lg font-semibold text-xs hover:bg-emerald-700 transition-colors flex items-center justify-center gap-1.5 cursor-pointer">
                        <Check size={14} />
                        <span>Yes (Approve Plan)</span>
                      </button>
                      <button className="flex-1 py-2 px-3 bg-red-600 text-white rounded-lg font-semibold text-xs hover:bg-red-700 transition-colors flex items-center justify-center gap-1.5 cursor-pointer">
                        <span>No (Reject)</span>
                      </button>
                    </div>
                  </div>
                </div>

                {/* Tool Approval Card */}
                <div className="space-y-4">
                  <div className="flex items-center gap-2">
                    <ShieldCheck size={20} className="text-amber-600" />
                    <h3 className="text-xl font-bold text-text-primary">2. Tool Approval Card</h3>
                  </div>
                  <p className="text-xs text-text-secondary leading-relaxed">
                    Triggered whenever an agent invokes a sensitive external tool. Includes payload verification and countdown timer.
                  </p>

                  <div className="p-5 bg-surface rounded-xl border-2 border-amber-300 shadow-xs space-y-4">
                    <div className="flex items-center justify-between pb-3 border-b border-border">
                      <div className="flex items-center gap-2">
                        <AlertCircle size={16} className="text-amber-600" />
                        <span className="font-bold text-sm text-text-primary">Tool Execution Request</span>
                      </div>
                      <span className="text-[11px] font-mono text-amber-700 bg-amber-50 px-2 py-0.5 rounded border border-amber-200">
                        Expires in: 04:59
                      </span>
                    </div>

                    <div className="space-y-2 text-xs">
                      <div className="flex justify-between py-1 border-b border-border-subtle">
                        <span className="text-text-muted">Target Tool:</span>
                        <code className="text-text-primary font-mono font-semibold">notion_create_page</code>
                      </div>
                      <div className="flex justify-between py-1 border-b border-border-subtle">
                        <span className="text-text-muted">Risk Level:</span>
                        <span className="text-amber-600 font-semibold uppercase">High (External Write)</span>
                      </div>
                      <div className="pt-1">
                        <span className="text-text-muted block mb-1">Payload Preview:</span>
                        <pre className="p-2 bg-surface-subtle rounded border border-border text-[11px] font-mono overflow-x-auto text-text-secondary">
                          {`{ "title": "Contract Audit Summary", "status": "Ready for Review" }`}
                        </pre>
                      </div>
                    </div>

                    <div className="pt-2 flex items-center gap-3">
                      <button className="flex-1 py-2 px-3 bg-emerald-600 text-white rounded-lg font-semibold text-xs hover:bg-emerald-700 transition-colors flex items-center justify-center gap-1.5 cursor-pointer">
                        <Check size={14} />
                        <span>Authorize Execution</span>
                      </button>
                      <button className="flex-1 py-2 px-3 bg-surface-muted text-text-secondary hover:text-red-600 rounded-lg font-semibold text-xs transition-colors flex items-center justify-center gap-1.5 cursor-pointer border border-border">
                        <span>Deny</span>
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* TAB 4: MCP INTEGRATIONS */}
            {activeTab === 'integrations' && (
              <div className="space-y-8 animate-in fade-in duration-300">
                <div className="max-w-3xl space-y-2">
                  <h3 className="text-2xl font-bold text-text-primary">Universal Integrations &amp; MCP Protocol</h3>
                  <p className="text-sm text-text-secondary leading-relaxed">
                    Nova implements the open <strong>Model Context Protocol (MCP)</strong> to integrate with enterprise knowledge bases, code repositories, and SaaS platforms.
                  </p>
                </div>

                <div className="grid md:grid-cols-4 gap-4">
                  {[
                    { step: '1', title: 'Browse Template', desc: 'Select from pre-configured enterprise templates (GitHub, Notion, Google Drive, Microsoft Learn) in the Integrations panel.' },
                    { step: '2', title: 'Authenticate', desc: 'Sign in securely with OAuth 2.0 or supply an API key. Nova never stores unencrypted client secrets.' },
                    { step: '3', title: 'Discover & Select Tools', desc: 'Nova probes the server and displays available tool capabilities. Check which tools are allowed for agents.' },
                    { step: '4', title: 'Assign in Builder', desc: 'Connections automatically become available in the Agent DNA Editor for assignment to crew roles.' },
                  ].map((st, i) => (
                    <div key={i} className="p-5 bg-surface-subtle/60 rounded-xl border border-border relative">
                      <span className="text-3xl font-extrabold text-primary/20 block mb-2">0{st.step}</span>
                      <h4 className="font-bold text-sm text-text-primary mb-1">{st.title}</h4>
                      <p className="text-xs text-text-secondary leading-relaxed">{st.desc}</p>
                    </div>
                  ))}
                </div>

                <div className="p-4 bg-surface-subtle rounded-xl border border-border flex flex-col sm:flex-row items-center justify-between gap-4">
                  <div className="space-y-1">
                    <span className="text-xs font-bold text-text-primary block">Connection Maintenance Actions</span>
                    <p className="text-xs text-text-muted">
                      Use <strong>Changing Allowed Tools</strong> for instant permission updates, <strong>Reconnect</strong> to refresh expired credentials, or <strong>Refresh Tools</strong> to sync new API capabilities.
                    </p>
                  </div>
                  <Link to="/integrations">
                    <Button size="sm" variant="secondary" className="whitespace-nowrap">
                      Explore Integrations
                    </Button>
                  </Link>
                </div>
              </div>
            )}

            {/* TAB 5: PUBLISHING & WIDGETS */}
            {activeTab === 'publishing' && (
              <div className="space-y-8 animate-in fade-in duration-300">
                <div className="max-w-3xl space-y-2">
                  <h3 className="text-2xl font-bold text-text-primary">Publishing Agents as Interactive Web Widgets</h3>
                  <p className="text-sm text-text-secondary leading-relaxed">
                    Publish any ready-made or custom agent directly to your public website. Nova handles branding, iframe isolation, token authentication, and visitor rate limits.
                  </p>
                </div>

                <div className="grid lg:grid-cols-3 gap-6">
                  {/* Mode 1 */}
                  <div className="p-5 bg-surface-subtle/50 rounded-xl border border-border space-y-3">
                    <div className="flex items-center gap-2">
                      <FileCode size={18} className="text-primary" />
                      <h4 className="font-bold text-sm text-text-primary">Script Loader (Recommended)</h4>
                    </div>
                    <p className="text-xs text-text-secondary">
                      Injects a lightweight floating bubble into your site that opens a responsive chat modal on click.
                    </p>
                    <div className="p-3 bg-slate-200 text-gray-200 rounded-lg text-xs font-mono overflow-x-auto relative group">
                      <code>{`<script src="https://arena.meridiansolutions.co.in/widget.js" data-token="pub_tok_..."></script>`}</code>
                    </div>
                  </div>

                  {/* Mode 2 */}
                  <div className="p-5 bg-surface-subtle/50 rounded-xl border border-border space-y-3">
                    <div className="flex items-center gap-2">
                      <Layout size={18} className="text-secondary" />
                      <h4 className="font-bold text-sm text-text-primary">iFrame Embed</h4>
                    </div>
                    <p className="text-xs text-text-secondary">
                      Embeds the agent directly inside a specific container, sidebar, or dedicated landing page section.
                    </p>
                    <div className="p-3 bg-slate-200 text-gray-200 rounded-lg text-xs font-mono overflow-x-auto">
                      <code>{`<iframe src="https://arena.meridiansolutions.co.in/embed/pub_tok_..." width="100%" height="600"></iframe>`}</code>
                    </div>
                  </div>

                  {/* Mode 3 */}
                  <div className="p-5 bg-surface-subtle/50 rounded-xl border border-border space-y-3">
                    <div className="flex items-center gap-2">
                      <Globe size={18} className="text-purple-600" />
                      <h4 className="font-bold text-sm text-text-primary">Direct Hosted URL</h4>
                    </div>
                    <p className="text-xs text-text-secondary">
                      Shareable standalone link for instant visitor access without requiring any website embedding.
                    </p>
                    <div className="p-3 bg-slate-200 text-gray-200 rounded-lg text-xs font-mono overflow-x-auto">
                      <code>https://arena.meridiansolutions.co.in/embed/pub_tok_...</code>
                    </div>
                  </div>
                </div>

                <div className="grid sm:grid-cols-2 gap-4 text-xs">
                  <div className="p-4 bg-surface rounded-xl border border-border space-y-1">
                    <strong className="text-text-primary flex items-center gap-1.5">
                      <RefreshCw size={14} className="text-primary" />
                      <span>Rotate Access Token</span>
                    </strong>
                    <p className="text-text-muted">
                      Instantly generates a new access key and invalidates previous tokens to maintain strict perimeter security.
                    </p>
                  </div>

                  <div className="p-4 bg-surface rounded-xl border border-border space-y-1">
                    <strong className="text-text-primary flex items-center gap-1.5">
                      <Lock size={14} className="text-red-600" />
                      <span>Revoke Publication</span>
                    </strong>
                    <p className="text-text-muted">
                      Completely terminates public access and stops the widget from responding to web traffic immediately.
                    </p>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* ─── E. USE CASES ────────────────────────────────────────────────── */}
      <section id="use-cases" className="py-16 sm:py-20 border-b border-border bg-surface-subtle/30">
        <div className="section-container space-y-12">
          {/* Section Header */}
          <div className="max-w-3xl space-y-3">
            <Badge variant="primary">Section 4: Enterprise Solutions</Badge>
            <h2 className="text-3xl sm:text-4xl font-bold text-text-primary tracking-tight">
              Real-World Enterprise Use Cases
            </h2>
            <p className="text-text-secondary text-base sm:text-lg leading-relaxed">
              Discover how organizations deploy Nova across legal, operational, customer-facing, and technical departments to unlock efficiency.
            </p>
          </div>

          <div className="grid md:grid-cols-2 gap-8">
            {/* Use Case 1 */}
            <div className="p-6 bg-surface rounded-2xl border border-border shadow-xs hover:shadow-md transition-shadow space-y-4">
              <div className="flex items-center justify-between">
                <Badge variant="primary">Legal &amp; Procurement</Badge>
                <span className="text-xs font-semibold text-text-muted">Contract Lifecycle</span>
              </div>

              <h3 className="text-xl font-bold text-text-primary">
                Automated Vendor Contract &amp; Compliance Audit
              </h3>

              <div className="space-y-3 text-sm">
                <div className="space-y-1">
                  <span className="text-xs font-bold text-red-600 uppercase tracking-wider block">The Problem</span>
                  <p className="text-text-secondary leading-relaxed">
                    Reviewing 50+ page vendor contracts for indemnity deviations, missing liability caps, and non-standard payment milestones requires hours of manual legal scanning.
                  </p>
                </div>

                <div className="space-y-1">
                  <span className="text-xs font-bold text-primary uppercase tracking-wider block">How Nova Solves It</span>
                  <p className="text-text-secondary leading-relaxed">
                    Users drag and drop contracts into Chats or deploy a Contract Review agent. Nova extracts every clause, audits payment milestones, and highlights deviations in a structured checklist.
                  </p>
                </div>

                <div className="pt-2 border-t border-border-subtle flex items-center justify-between text-xs">
                  <span className="font-semibold text-text-primary">Expected Benefit:</span>
                  <span className="text-emerald-700 font-bold bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                    85% Faster Review &amp; Zero Missed Clauses
                  </span>
                </div>
              </div>
            </div>

            {/* Use Case 2 */}
            <div className="p-6 bg-surface rounded-2xl border border-border shadow-xs hover:shadow-md transition-shadow space-y-4">
              <div className="flex items-center justify-between">
                <Badge variant="secondary">Strategy &amp; Research</Badge>
                <span className="text-xs font-semibold text-text-muted">Executive Intelligence</span>
              </div>

              <h3 className="text-xl font-bold text-text-primary">
                Multi-Source Document Synthesis &amp; Artifact Generation
              </h3>

              <div className="space-y-3 text-sm">
                <div className="space-y-1">
                  <span className="text-xs font-bold text-red-600 uppercase tracking-wider block">The Problem</span>
                  <p className="text-text-secondary leading-relaxed">
                    Synthesizing quarterly reports, SOWs, and market whitepapers into executive briefings involves tedious copy-pasting across disparate spreadsheets and slide decks.
                  </p>
                </div>

                <div className="space-y-1">
                  <span className="text-xs font-bold text-secondary uppercase tracking-wider block">How Nova Solves It</span>
                  <p className="text-text-secondary leading-relaxed">
                    Agents in the Command Center cross-reference multiple uploaded attachments, delegate sub-tasks through the Collaboration Flow, and export structured CSV tables and downloadable visual charts.
                  </p>
                </div>

                <div className="pt-2 border-t border-border-subtle flex items-center justify-between text-xs">
                  <span className="font-semibold text-text-primary">Expected Benefit:</span>
                  <span className="text-secondary font-bold bg-secondary-light px-2 py-0.5 rounded border border-secondary/20">
                    Hours of Research Condensed into Minutes
                  </span>
                </div>
              </div>
            </div>

            {/* Use Case 3 */}
            <div className="p-6 bg-surface rounded-2xl border border-border shadow-xs hover:shadow-md transition-shadow space-y-4">
              <div className="flex items-center justify-between">
                <Badge variant="warning">Marketing &amp; Support</Badge>
                <span className="text-xs font-semibold text-text-muted">Customer Self-Service</span>
              </div>

              <h3 className="text-xl font-bold text-text-primary">
                24/7 Public Web Knowledge Assistant
              </h3>

              <div className="space-y-3 text-sm">
                <div className="space-y-1">
                  <span className="text-xs font-bold text-red-600 uppercase tracking-wider block">The Problem</span>
                  <p className="text-text-secondary leading-relaxed">
                    Support desks are inundated with routine questions regarding product features, pricing tiers, and SLA policies, leading to delayed response times and lost prospects.
                  </p>
                </div>

                <div className="space-y-1">
                  <span className="text-xs font-bold text-amber-700 uppercase tracking-wider block">How Nova Solves It</span>
                  <p className="text-text-secondary leading-relaxed">
                    The support team tunes an agent’s DNA, attaches company guidelines, and publishes it via a script loader snippet directly to the website footer with branded styling.
                  </p>
                </div>

                <div className="pt-2 border-t border-border-subtle flex items-center justify-between text-xs">
                  <span className="font-semibold text-text-primary">Expected Benefit:</span>
                  <span className="text-purple-700 font-bold bg-purple-50 px-2 py-0.5 rounded border border-purple-200">
                    Instant 24/7 Visitor Support with Zero Dev Overhead
                  </span>
                </div>
              </div>
            </div>

            {/* Use Case 4 */}
            <div className="p-6 bg-surface rounded-2xl border border-border shadow-xs hover:shadow-md transition-shadow space-y-4">
              <div className="flex items-center justify-between">
                <Badge variant="success">DevOps &amp; IT Ops</Badge>
                <span className="text-xs font-semibold text-text-muted">Safe Automation</span>
              </div>

              <h3 className="text-xl font-bold text-text-primary">
                Governed API Orchestration with Human-in-the-Loop
              </h3>

              <div className="space-y-3 text-sm">
                <div className="space-y-1">
                  <span className="text-xs font-bold text-red-600 uppercase tracking-wider block">The Problem</span>
                  <p className="text-text-secondary leading-relaxed">
                    Fully automated agents running write commands on production databases or ticketing platforms pose catastrophic operational outage risks without human sign-off.
                  </p>
                </div>

                <div className="space-y-1">
                  <span className="text-xs font-bold text-emerald-700 uppercase tracking-wider block">How Nova Solves It</span>
                  <p className="text-text-secondary leading-relaxed">
                    Sensitive MCP tools are governed with <em>“require approval”</em> in the DNA Editor. The agent halts and serves a visual Tool Approval card displaying arguments and expiration times before mutating data.
                  </p>
                </div>

                <div className="pt-2 border-t border-border-subtle flex items-center justify-between text-xs">
                  <span className="font-semibold text-text-primary">Expected Benefit:</span>
                  <span className="text-emerald-700 font-bold bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                    100% Governed Actions &amp; Zero Accidental Mutations
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ─── F. GETTING STARTED ─────────────────────────────────────────── */}
      <section id="getting-started" className="py-16 sm:py-20 border-b border-border">
        <div className="section-container space-y-12">
          {/* Section Header */}
          <div className="max-w-3xl space-y-3">
            <Badge variant="primary">Section 5: Tutorial &amp; Onboarding</Badge>
            <h2 className="text-3xl sm:text-4xl font-bold text-text-primary tracking-tight">
              Step-by-Step Getting Started
            </h2>
            <p className="text-text-secondary text-base sm:text-lg leading-relaxed">
              Follow this verified 5-step tutorial to go from signing up to running your first governed AI agent.
            </p>
          </div>

          <div className="space-y-6">
            {[
              {
                step: '01',
                title: 'Create Your Account & Sign In',
                details: [
                  'Navigate to the Sign up page, enter your Name, Email, and Password.',
                  'Submit the registration form and sign in with your credentials.',
                  'You land directly on the Dashboard overview. Sessions persist securely while you work.',
                  'If you forget your password, use the Forgot Password link to receive a secure reset token via email.'
                ],
                badge: 'Account Setup',
                actionLabel: 'Go to Sign In',
                actionLink: '/login'
              },
              {
                step: '02',
                title: 'Start Chatting with Your Documents',
                details: [
                  'Click Chats in the sidebar navigation and select New chat.',
                  'Drag and drop PDF, DOCX, or TXT documents directly into the bottom Composer.',
                  'Observe the extraction status chip indicating parsing completion.',
                  'Ask questions like “List all payment terms in this contract” or pick a starter chip.',
                  'Pin high-priority conversations to the top of the rail for immediate reference.'
                ],
                badge: 'Chats Workspace',
                actionLabel: 'Open Chats',
                actionLink: '/chats'
              },
              {
                step: '03',
                title: 'Build a Custom Agent Blueprint',
                details: [
                  'Open Builder from the sidebar navigation.',
                  'Enter an agent name and describe its purpose in plain English (e.g., “Review vendor contracts and flag compliance risks”).',
                  'Click Preview to automatically generate the agent blueprint and crew configuration.',
                  'Review the proposed crew roles and default tools, then click Create to commit the agent.'
                ],
                badge: 'Agent Builder',
                actionLabel: 'Launch Builder',
                actionLink: '/builder'
              },
              {
                step: '04',
                title: 'Execute in the Mission Command Center',
                details: [
                  'Navigate to Catalog, select your agent, and click Chat.',
                  'Enter instructions and monitor the Live Mission Trace panel as the agent plans and executes.',
                  'Watch the Collaboration Flow canvas and timeline to inspect multi-agent task handoffs.',
                  'If a Flight Plan card appears, review every proposed step and click Yes (Approve).',
                  'Inspect and download generated artifacts (CSV tables, charts, JSON) from artifact cards.'
                ],
                badge: 'Command Center',
                actionLabel: 'Explore Catalog',
                actionLink: '/catalog'
              },
              {
                step: '05',
                title: 'Connect Tools & Publish as Web Widget',
                details: [
                  'Open Integrations to connect external SaaS platforms (GitHub, Notion, Google Drive) via OAuth.',
                  'In DNA Editor, fine-tune tool governance rules and output validation checklists.',
                  'Click Publish on your agent card to customize colors, positioning, and rate limits.',
                  'Copy the script loader snippet and paste it into your company website HTML.'
                ],
                badge: 'Distribution',
                actionLabel: 'View Integrations',
                actionLink: '/integrations'
              },
            ].map((st, i) => (
              <div key={i} className="p-6 sm:p-8 bg-surface-subtle/50 rounded-2xl border border-border flex flex-col lg:flex-row items-start justify-between gap-6 hover:bg-surface hover:shadow-xs transition-all">
                <div className="flex items-start gap-5 max-w-3xl">
                  <span className="text-2xl sm:text-3xl font-extrabold text-primary font-mono bg-primary-light px-3.5 py-1 rounded-xl shrink-0">
                    {st.step}
                  </span>
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-xl font-bold text-text-primary">{st.title}</h3>
                      <Badge variant="primary">{st.badge}</Badge>
                    </div>
                    <ul className="space-y-1.5 text-sm text-text-secondary leading-relaxed">
                      {st.details.map((d, dIdx) => (
                        <li key={dIdx} className="flex items-start gap-2">
                          <CheckCircle2 size={15} className="text-primary shrink-0 mt-0.5" />
                          <span>{d}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>

                <div className="shrink-0 w-full lg:w-auto pt-2 lg:pt-0">
                  <Link to={st.actionLink} className="block w-full">
                    <Button size="sm" variant="secondary" className="w-full justify-center">
                      <span>{st.actionLabel}</span>
                      <ArrowRight size={14} />
                    </Button>
                  </Link>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ─── G. TROUBLESHOOTING & FAQ + QUICK REFERENCE ─────────────────── */}
      <section id="faq" className="py-16 sm:py-20 border-b border-border bg-surface-subtle/40">
        <div className="section-container space-y-12">
          {/* Section Header */}
          <div className="max-w-3xl space-y-3">
            <Badge variant="primary">Section 6: Support &amp; Shortcuts</Badge>
            <h2 className="text-3xl sm:text-4xl font-bold text-text-primary tracking-tight">
              Troubleshooting &amp; Quick Reference
            </h2>
            <p className="text-text-secondary text-base sm:text-lg leading-relaxed">
              Quickly resolve common operational questions and master keyboard shortcuts for accelerated productivity.
            </p>
          </div>

          <div className="grid lg:grid-cols-12 gap-8 items-start">
            {/* Troubleshooting Table (Left 7 cols) */}
            <div className="lg:col-span-7 space-y-4">
              <h3 className="text-lg font-bold text-text-primary flex items-center gap-2">
                <HelpCircle size={18} className="text-primary" />
                <span>Troubleshooting Common Scenarios</span>
              </h3>

              <div className="overflow-x-auto rounded-xl border border-border bg-surface shadow-2xs">
                <table className="w-full text-left text-xs sm:text-sm border-collapse">
                  <thead>
                    <tr className="bg-surface-subtle border-b border-border text-text-secondary font-semibold text-xs uppercase tracking-wider">
                      <th className="py-3 px-4">Encountered Issue</th>
                      <th className="py-3 px-4">Recommended Resolution</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border text-text-primary">
                    <tr className="hover:bg-surface-subtle/50">
                      <td className="py-3 px-4 font-semibold text-red-600">Logged out unexpectedly</td>
                      <td className="py-3 px-4 text-text-secondary">Session expired after inactivity; simply sign in again with your credentials.</td>
                    </tr>
                    <tr className="hover:bg-surface-subtle/50">
                      <td className="py-3 px-4 font-semibold text-text-primary">Upload stuck or failed</td>
                      <td className="py-3 px-4 text-text-secondary">Verify file format (PDF, DOCX, TXT) and network connection, then retry.</td>
                    </tr>
                    <tr className="hover:bg-surface-subtle/50">
                      <td className="py-3 px-4 font-semibold text-text-primary">Conversation missing from rail</td>
                      <td className="py-3 px-4 text-text-secondary">Refresh the browser; active and recent chats will automatically reload from history.</td>
                    </tr>
                    <tr className="hover:bg-surface-subtle/50">
                      <td className="py-3 px-4 font-semibold text-amber-600">Agent waiting &amp; not responding</td>
                      <td className="py-3 px-4 text-text-secondary">Check for a pending **Flight Plan** or **Tool Approval** card requiring human sign-off.</td>
                    </tr>
                    <tr className="hover:bg-surface-subtle/50">
                      <td className="py-3 px-4 font-semibold text-amber-600">Approval card expired</td>
                      <td className="py-3 px-4 text-text-secondary">Approval cards have timeout limits. Re-send your prompt to the agent to generate a fresh card.</td>
                    </tr>
                    <tr className="hover:bg-surface-subtle/50">
                      <td className="py-3 px-4 font-semibold text-text-primary">Integration fails to connect</td>
                      <td className="py-3 px-4 text-text-secondary">Click **Reconnect** in the Integrations panel to refresh expired OAuth tokens or API keys.</td>
                    </tr>
                    <tr className="hover:bg-surface-subtle/50">
                      <td className="py-3 px-4 font-semibold text-text-primary">Widget not visible on website</td>
                      <td className="py-3 px-4 text-text-secondary">Confirm the script snippet is pasted before the closing &lt;/body&gt; tag and publication status is Active.</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>

            {/* Quick Reference Keyboard Shortcuts (Right 5 cols) */}
            <div className="lg:col-span-5 space-y-4">
              <h3 className="text-lg font-bold text-text-primary flex items-center gap-2">
                <KeyboardIcon size={18} className="text-secondary" />
                <span>Quick Reference Shortcuts</span>
              </h3>

              <div className="p-5 bg-surface rounded-xl border border-border shadow-2xs space-y-3">
                <div className="flex items-center justify-between pb-2.5 border-b border-border-subtle text-xs">
                  <span className="text-text-secondary">Send message</span>
                  <kbd className="px-2 py-1 bg-surface-subtle border border-border rounded font-mono font-bold text-text-primary">Enter</kbd>
                </div>

                <div className="flex items-center justify-between pb-2.5 border-b border-border-subtle text-xs">
                  <span className="text-text-secondary">Insert new line in composer</span>
                  <kbd className="px-2 py-1 bg-surface-subtle border border-border rounded font-mono font-bold text-text-primary">Shift + Enter</kbd>
                </div>

                <div className="flex items-center justify-between pb-2.5 border-b border-border-subtle text-xs">
                  <span className="text-text-secondary">Attach file to message</span>
                  <span className="px-2 py-1 bg-surface-subtle border border-border rounded font-mono text-[11px] text-text-primary">Drag &amp; Drop / Paperclip</span>
                </div>

                <div className="flex items-center justify-between pb-2.5 border-b border-border-subtle text-xs">
                  <span className="text-text-secondary">Approve / Reject Flight Plan</span>
                  <span className="px-2 py-1 bg-surface-subtle border border-border rounded font-mono text-[11px] text-text-primary">Click Yes / No Card Buttons</span>
                </div>

                <div className="flex items-center justify-between text-xs">
                  <span className="text-text-secondary">Inspect Real-Time Trace</span>
                  <span className="px-2 py-1 bg-surface-subtle border border-border rounded font-mono text-[11px] text-text-primary">Command Center Trace Tab</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ─── H. FINAL DOCUMENTATION CTA ──────────────────────────────────── */}
      <section className="py-16 sm:py-20 ink bg-slate-900 text-white">
        <div className="section-container">
          <div className="max-w-4xl mx-auto text-center space-y-8">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/10 border border-white/20 text-xs font-medium text-gray-200">
              <Sparkles size={13} className="text-primary-light" />
              <span>Complete Enterprise AI Nova Reference</span>
            </div>

            <h2 className="text-3xl sm:text-4xl lg:text-5xl font-bold tracking-tight leading-tight">
              Ready to Put AI Nova to Work for Your Enterprise?
            </h2>

            <p className="text-base sm:text-lg text-gray-300 max-w-2xl mx-auto leading-relaxed">
              Download the complete documentation user guide for offline reference, or start building intelligent autonomous agents directly in your workspace today.
            </p>

            <div className="flex flex-col sm:flex-row items-center justify-center gap-4 pt-2">
              <a
                href="/Nova_User_Guide.docx"
                download="Nova_User_Guide.docx"
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2.5 px-7 py-4 rounded-xl bg-primary text-white font-bold text-sm hover:bg-primary-hover active:bg-primary-active shadow-lg transition-all duration-200 group cursor-pointer"
              >
                <Download size={18} className="group-hover:-translate-y-0.5 transition-transform" />
                <span>Download Full Documentation (DOCX)</span>
              </a>

              <Link to="/login" className="w-full sm:w-auto">
                <button className="w-full inline-flex items-center justify-center gap-2 px-7 py-4 rounded-xl bg-surface text-text-primary font-bold text-sm hover:bg-gray-100 shadow-md transition-all duration-200 cursor-pointer">
                  <span>Sign In to Nova</span>
                  <ArrowRight size={16} />
                </button>
              </Link>
            </div>

            <div className="pt-2 text-xs text-gray-400 flex items-center justify-center gap-3">
              <span>Official User Guide &amp; Tutorial (.DOCX)</span>
              <span>•</span>
              <span>Meridian Solutions &copy; 2026</span>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}

function KeyboardIcon({ size = 16, className = '' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className}>
      <rect width="20" height="14" x="2" y="5" rx="2" />
      <line x1="6" x2="6.01" y1="9" y2="9" />
      <line x1="10" x2="10.01" y1="9" y2="9" />
      <line x1="14" x2="14.01" y1="9" y2="9" />
      <line x1="18" x2="18.01" y1="9" y2="9" />
      <line x1="7" x2="17" y1="13" y2="13" />
    </svg>
  );
}
