import React from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus, Bot, Activity, ArrowRight, ShieldCheck, Zap, Wrench, MessageSquare, Blocks, Settings, Users, MessagesSquare } from 'lucide-react';
import Card from '../components/Card';
import Button from '../components/Button';
import { useAgent } from '../context/AgentContext';
import { SkeletonStatCard, SkeletonAgentCard } from '../components/skeleton';

export default function Dashboard() {
  const navigate = useNavigate();
  const { agents, loading } = useAgent();

  const stats = [
    { 
      id: 1, 
      label: 'Active Deployments', 
      value: (agents?.length ?? 0).toString(), 
      change: 'Live Agents', 
      icon: Bot, 
      iconBg: 'bg-primary-light text-primary border-primary/20' 
    },
    { 
      id: 2, 
      label: 'Compute Status', 
      value: 'Optimal', 
      change: 'Operational', 
      icon: Zap, 
      iconBg: 'bg-emerald-50 text-emerald-600 border-emerald-100' 
    },
    { 
      id: 3, 
      label: 'Security Layer', 
      value: 'Active', 
      change: 'Enforced', 
      icon: ShieldCheck, 
      iconBg: 'bg-blue-50 text-blue-600 border-blue-100' 
    },
    {
      id: 4,
      label: 'Connected Tools',
      value: new Set((agents ?? []).flatMap((a) => a._blueprint?.tools || [])).size.toString(),
      change: 'Across agents',
      icon: Wrench,
      iconBg: 'bg-primary-light text-primary border-primary/20'
    },
    {
      id: 5,
      label: 'Sub-agents',
      value: (agents ?? []).reduce((n, a) => n + (a._blueprint?.crew_roles?.length || 0), 0).toString(),
      change: 'Across agents',
      icon: Users,
      iconBg: 'bg-primary-light text-primary border-primary/20'
    },
    {
      id: 6,
      label: 'Teams Connected',
      value: (agents ?? []).filter((a) => a.teams_integration?.status === 'connected').length.toString(),
      change: 'Published agents',
      icon: MessagesSquare,
      iconBg: 'bg-blue-50 text-blue-600 border-blue-100'
    },
  ];

  const quickActions = [
    { path: '/builder', label: 'Build an agent', hint: 'Describe it and deploy', icon: Plus },
    { path: '/chats', label: 'Open chats', hint: 'Continue a conversation', icon: MessageSquare },
    { path: '/integrations', label: 'Add integrations', hint: 'Connect tools and apps', icon: Blocks },
    { path: '/settings', label: 'Settings', hint: 'Manage your workspace', icon: Settings },
  ];

  const formatCardDate = (dateVal) => {
    if (!dateVal) return 'Active';
    const d = new Date(dateVal);
    if (isNaN(d.getTime())) return 'Active';
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
  };

  return (
    <div className="max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-8 py-5 animate-in fade-in duration-500">
      
      {/* ─── HERO SECTION ────────────────────────────────────────── */}
      <div className="mb-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-border">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 bg-primary-light border border-primary/20 rounded-md text-[11px] font-semibold text-primary">
            <ShieldCheck size={13} />
            Enterprise Workspace
          </div>
          <h1 className="text-2xl sm:text-3xl font-bold text-text-primary tracking-tight">Intelligence Command</h1>
          <p className="text-sm text-text-secondary max-w-2xl">
            Orchestrate your autonomous agent workforce and monitor real-time decision telemetry across your organization.
          </p>
        </div>
        
        <div className="shrink-0">
          <Button 
            onClick={() => navigate('/builder')} 
            className="rounded-xl px-4 py-2.5 font-semibold text-xs shadow-xs flex items-center gap-2"
          >
            <Plus size={16} /> Deploy New Agent
          </Button>
        </div>
      </div>

      {/* ─── STATS GRID ─────────────────────────────────────────── */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3 mb-6">
        {loading ? (
          <>
            <SkeletonStatCard />
            <SkeletonStatCard />
            <SkeletonStatCard />
            <SkeletonStatCard />
            <SkeletonStatCard />
            <SkeletonStatCard />
          </>
        ) : (
          stats.map((stat) => (
            <Card key={stat.id} className={`aspect-square !p-4 ${['tone-green','tone-indigo','tone-orange','tone-blue','tone-purple','tone-red'][stats.indexOf(stat) % 6]}`}>
              <div className="flex h-full flex-col items-center justify-center gap-2 text-center">
                <div className={`w-11 h-11 shrink-0 rounded-2xl border flex items-center justify-center ${stat.iconBg}`}>
                  <stat.icon className="w-5 h-5" />
                </div>
                <h3 className="gcard-value !text-[30px]">{stat.value}</h3>
                <div className="min-w-0">
                  <p className="gcard-label">{stat.label}</p>
                  <p className="gcard-sub">{stat.change}</p>
                </div>
              </div>
            </Card>
          ))
        )}
      </div>

      {/* ─── ACTIVE REGISTRIES SECTION ───────────────────────────── */}
      <div className="space-y-5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 bg-primary-light text-primary rounded-lg border border-primary/20 flex items-center justify-center">
              <Activity size={16} />
            </div>
            <div>
              <h2 className="text-lg font-bold text-text-primary tracking-tight">Active Registries</h2>
              <p className="text-xs text-text-secondary">Direct access to your configured agents</p>
            </div>
          </div>
          <button 
            onClick={() => navigate('/catalog')} 
            className="text-xs font-semibold text-primary hover:text-primary-hover flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            View Full Catalog <ArrowRight size={13} />
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4 gap-3">
          {loading ? (
            <>
              <SkeletonAgentCard variant="dashboard" />
              <SkeletonAgentCard variant="dashboard" />
              <SkeletonAgentCard variant="dashboard" />
            </>
          ) : agents.length > 0 ? (
            agents.map((agent) => (
              <button
                key={agent.id}
                type="button"
                onClick={() => navigate(`/chat/${agent.id}`)}
                title={agent.purpose || undefined}
                className="gcard gcard-compact gcard-hover tone-indigo group flex items-center gap-3 px-3 py-2.5 text-left cursor-pointer"
              >
                <span className="w-9 h-9 shrink-0 bg-primary/10 rounded-full flex items-center justify-center text-primary font-bold text-sm group-hover:bg-primary group-hover:text-white transition-colors">
                  {(agent.name || 'A').charAt(0).toUpperCase()}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-bold text-text-primary group-hover:text-primary transition-colors">{agent.name}</span>
                  <span className="mt-0.5 flex items-center gap-1.5 text-[11px] text-text-muted">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" aria-hidden="true" />
                    Live · {formatCardDate(agent.createdAt)}
                  </span>
                </span>
                <ArrowRight size={15} className="shrink-0 text-text-muted group-hover:text-primary group-hover:translate-x-0.5 transition-all" />
              </button>
            ))
          ) : (
            <div className="col-span-full py-16 px-6 text-center border border-dashed border-border rounded-2xl bg-surface-subtle/50">
              <div className="w-12 h-12 bg-surface border border-border rounded-xl flex items-center justify-center mx-auto mb-4 text-text-muted shadow-2xs">
                <Bot size={24} />
              </div>
              <h3 className="text-base font-semibold text-text-primary mb-1">No custom agents found</h3>
              <p className="text-xs text-text-secondary mb-6 max-w-sm mx-auto">
                Get started by creating your first AI assistant to see it here.
              </p>
              <Button onClick={() => navigate('/builder')} className="rounded-xl px-5 py-2 text-xs font-semibold">
                <Plus size={14} /> Deploy Agent
              </Button>
            </div>
          )}
        </div>
      </div>

      {/* ─── QUICK ACTIONS ──────────────────────────────────────── */}
      <div className="mt-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {quickActions.map((action) => (
          <button
            key={action.path}
            type="button"
            onClick={() => navigate(action.path)}
            className="gcard gcard-compact gcard-hover tone-indigo group flex flex-col items-start gap-3 p-4 text-left cursor-pointer"
          >
            <span className="w-10 h-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center group-hover:bg-primary group-hover:text-white transition-colors">
              <action.icon size={20} />
            </span>
            <span>
              <span className="block text-sm font-bold text-text-primary">{action.label}</span>
              <span className="block text-xs text-text-muted">{action.hint}</span>
            </span>
          </button>
        ))}
      </div>

    </div>
  );
}
