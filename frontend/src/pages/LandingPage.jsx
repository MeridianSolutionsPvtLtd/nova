import React from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Cpu, Settings, Cloud, Shield, TrendingUp, Headphones, BarChart3,
  ArrowRight, Bot, MessageSquare,
} from 'lucide-react';
import Button from '../components/Button';
import { services, whyChooseUs } from '../data/mockData';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../theme';

const iconMap = {
  Cpu, Settings, Cloud, Shield, TrendingUp, Headphones, BarChart3,
};

const steps = [
  {
    title: 'Describe Your Agent',
    description: 'Provide natural-language instructions detailing your agent\'s mission, tone, and operational boundaries.',
    icon: MessageSquare,
  },
  {
    title: 'Configure DNA',
    description: 'Fine-tune multi-agent workforce roles, attach native or MCP tools, and establish validation rules.',
    icon: Settings,
  },
  {
    title: 'Deploy to Registry',
    description: 'Instantly publish your configured agent to your active registry with deterministic execution policies.',
    icon: Cpu,
  },
  {
    title: 'Execute & Monitor',
    description: 'Interact via chat or automated tasks while tracking decision telemetry and approving sensitive actions.',
    icon: Bot,
  },
];

const highlights = ['Enterprise Security', 'Model Context Protocol (MCP)', 'Human-in-the-Loop Governance'];

/* Hairline-divided grid: the 1px gap lets the border colour show through */
const hairlineGrid = 'grid gap-px bg-border border border-border rounded-2xl overflow-hidden';
const cell = 'group bg-canvas p-7 transition-colors duration-300 hover:bg-surface';

function SectionHeading({ eyebrow, title, description }) {
  return (
    <div className="max-w-2xl mb-14">
      <p className="eyebrow mb-4">{eyebrow}</p>
      <h2 className="text-3xl sm:text-4xl tracking-tight mb-4">{title}</h2>
      <p className="text-sm text-text-secondary leading-relaxed">{description}</p>
    </div>
  );
}

export default function LandingPage() {
  const navigate = useNavigate();
  const { isAuthenticated } = useAuth();
  const { theme } = useTheme();

  const handlePrimaryAction = () => {
    navigate(isAuthenticated ? '/dashboard' : '/login');
  };

  return (
    <div className="bg-canvas">
      {/* ─── HERO ────────────────────────────────────────────────── */}
      <section className="aurora border-b border-border overflow-hidden">
        <div>
          <div className="section-container py-16 lg:py-24">
            <div className="grid lg:grid-cols-2 gap-14 items-center">
              <div className="max-w-xl animate-in fade-in duration-500">
                <p className="eyebrow mb-6">Enterprise Autonomous Platform</p>

                <h1 className="text-4xl sm:text-5xl lg:text-6xl leading-[1.05] tracking-tighter mb-6">
                  Build Intelligent <span className="text-gradient">Autonomous Agents</span> in Minutes
                </h1>

                <p className="text-base sm:text-lg text-text-secondary leading-relaxed mb-9">
                  Meridian – Nova delivers enterprise-grade autonomous agents that automate complex workflows,
                  orchestrate tool execution, and integrate with existing enterprise infrastructure.
                </p>

                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 mb-10">
                  <Button onClick={handlePrimaryAction} size="lg">
                    <span>{isAuthenticated ? 'Go to Dashboard' : 'Get Started'}</span>
                    <ArrowRight size={16} />
                  </Button>
                  <Button variant="secondary" size="lg" onClick={() => navigate('/catalog')}>
                    Explore Agent Catalog
                  </Button>
                </div>

                <ul className="flex flex-wrap gap-x-6 gap-y-2 font-mono text-[11px] text-text-muted">
                  {highlights.map((item) => (
                    <li key={item} className="flex items-center gap-2">
                      <span className="w-1 h-1 rounded-full bg-accent shadow-[0_0_8px_var(--color-accent)]" />
                      {item}
                    </li>
                  ))}
                </ul>
              </div>

              <div className="relative animate-in zoom-in-95 duration-700">
                <div className="absolute inset-8 bg-primary/20 blur-3xl rounded-full" aria-hidden="true" />
                <iframe
                  src={`/Nova%20%E2%80%93%20compass%20hero%20animation.html?theme=${theme}`}
                  title="Meridian – Nova Compass Hero Animation"
                  className="relative w-full aspect-square max-w-[540px] mx-auto rounded-3xl border border-border block"
                  loading="eager"
                  scrolling="no"
                />
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ─── SERVICES ────────────────────────────────────────────── */}
      <section id="services" className="py-20 lg:py-28 border-b border-border scroll-mt-16">
        <div className="section-container">
          <SectionHeading
            eyebrow="Platform Capabilities"
            title="Comprehensive AI Solutions for Enterprise"
            description="From workflow automation to compliance oversight, Nova provides an extensible infrastructure for autonomous operations."
          />
          <div className={`${hairlineGrid} grid-cols-1 sm:grid-cols-2 lg:grid-cols-4`}>
            {services.map((service) => {
              const Icon = iconMap[service.icon] || Cpu;
              return (
                <div key={service.id} className={cell}>
                  <Icon size={20} className="mb-8 text-text-muted transition-colors group-hover:text-accent" />
                  <h3 className="text-base mb-2">{service.title}</h3>
                  <p className="text-xs text-text-secondary leading-relaxed">{service.description}</p>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* ─── AGENT LIFECYCLE ─────────────────────────────────────── */}
      <section id="workflow" className="py-20 lg:py-28 border-b border-border scroll-mt-16">
        <div className="section-container">
          <SectionHeading
            eyebrow="Agent Lifecycle"
            title="How Meridian – Nova Works"
            description="Architect, customize, deploy, and interact with autonomous agents through a unified enterprise control plane."
          />
          <ol className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-x-8 gap-y-12">
            {steps.map((item, idx) => (
              <li key={item.title} className="relative border-t border-border pt-6">
                <span className="absolute -top-px left-0 h-px w-12 bg-primary" />
                <div className="flex items-center justify-between mb-5">
                  <span className="font-mono text-xs text-text-muted">0{idx + 1}</span>
                  <item.icon size={18} className="text-primary" />
                </div>
                <h3 className="text-base mb-2">{item.title}</h3>
                <p className="text-xs text-text-secondary leading-relaxed">{item.description}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* ─── TRUST & SECURITY ────────────────────────────────────── */}
      <section className="py-20 lg:py-28 border-b border-border">
        <div className="section-container">
          <SectionHeading
            eyebrow="Enterprise Ready"
            title="Built for Security, Reliability, and Scale"
            description="Designed from the ground up to respect enterprise data privacy, governance, and operational resilience."
          />
          <div className={`${hairlineGrid} grid-cols-1 md:grid-cols-2 lg:grid-cols-3`}>
            {whyChooseUs.slice(0, 6).map((item) => (
              <div key={item.id} className={cell}>
                <h4 className="text-sm mb-2">{item.title}</h4>
                <p className="text-xs text-text-secondary leading-relaxed">{item.description}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ─── CLOSING CTA ─────────────────────────────────────────── */}
      <section className="aurora py-24">
        <div className="section-container text-center">
          <h2 className="text-3xl sm:text-4xl tracking-tight mb-4">
            Ready to Orchestrate Your <span className="text-gradient">Autonomous Workforce?</span>
          </h2>
          <p className="text-sm text-text-secondary max-w-md mx-auto mb-8 leading-relaxed">
            Experience deterministic agent execution, verified MCP tool integration, and human-governed workflows.
          </p>
          <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
            <Button onClick={handlePrimaryAction}>
              {isAuthenticated ? 'Open Intelligence Command' : 'Create Free Account'}
            </Button>
            <Button variant="secondary" onClick={() => navigate('/catalog')}>
              View Agent Registries
            </Button>
          </div>
        </div>
      </section>
    </div>
  );
}
