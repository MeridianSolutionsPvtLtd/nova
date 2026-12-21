import React, { useState, useEffect } from 'react';
import { Link, useLocation, useNavigate, Navigate } from 'react-router-dom';
import {
  LayoutDashboard, Bot, PlusCircle, MessageSquare,
  ChevronLeft, LogOut, AlertTriangle, Blocks, Menu, Settings, Search
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import Button from '../components/Button';
import BrandLockup from '../components/BrandLockup';
import { AvatarFace, AvatarPicker, useUserAvatar } from '../components/UserAvatar';
import CommandPalette from '../components/CommandPalette';
import ThemeToggle from '../components/ThemeToggle';
import ConnectionBanner from '../components/ConnectionBanner';

const sidebarLinks = [
  { group: 'Workspace', label: 'Overview', icon: LayoutDashboard, href: '/dashboard' },
  { label: 'My Agents', icon: Bot, href: '/catalog' },
  { group: 'Build', label: 'Agent Builder', icon: PlusCircle, href: '/builder' },
  { label: 'Integrations', icon: Blocks, href: '/integrations' },
  { group: 'Converse', label: 'Chats', icon: MessageSquare, href: '/chats' },
  { group: 'Account', label: 'Settings', icon: Settings, href: '/settings' },
];

const SIDEBAR_KEY = 'nova_sidebar_collapsed';
const isNarrow = () => window.innerWidth < 768;

export default function DashboardLayout({ children }) {
  const [collapsed, setCollapsed] = useState(
    () => isNarrow() || localStorage.getItem(SIDEBAR_KEY) === 'true'
  );
  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();
  const { logout, isAuthenticated, user } = useAuth();

  // Responsive: auto-collapse on tablet/mobile screens
  useEffect(() => {
    const handleResize = () => {
      if (window.innerWidth < 768) {
        setCollapsed(true);
      }
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // Remember the desktop preference; the mobile drawer is always transient
  useEffect(() => {
    if (!isNarrow()) localStorage.setItem(SIDEBAR_KEY, String(collapsed));
  }, [collapsed]);

  // Close the mobile drawer after navigating
  useEffect(() => {
    if (isNarrow()) setCollapsed(true);
  }, [location.pathname]);

  // Ctrl/Cmd + K opens the command palette, Escape dismisses dialogs
  useEffect(() => {
    const handleKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((open) => !open);
      } else if (e.key === 'Escape') {
        setShowLogoutConfirm(false);
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, []);

  // Matches the agent chat (/chat, /chat/:agentId) AND the persona chats
  // (/chats, /chats/:chatId) — both render full-screen with the app nav hidden.
  const isChatMode = location.pathname.startsWith('/chat');

  const avatar = useUserAvatar(user);
  const [avatarPickerOpen, setAvatarPickerOpen] = useState(false);

  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }

  const handleConfirmLogout = () => {
    logout();
    navigate('/login');
  };

  const userName = user?.name || user?.username || 'Admin User';
  const userEmail = user?.email || 'admin@meridian.com';

  const pageTitle =
    sidebarLinks.find((link) => location.pathname.startsWith(link.href))?.label || 'Workspace';
  const palette = <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />;

  if (isChatMode) {
    return (
      <div className="h-screen w-screen overflow-hidden bg-canvas">
        {children}
        {palette}
      </div>
    );
  }

  return (
    <div className="flex h-screen bg-canvas overflow-hidden">
      {/* Dimmed backdrop behind the mobile drawer */}
      {!collapsed && (
        <button
          type="button"
          aria-label="Close navigation"
          onClick={() => setCollapsed(true)}
          className="md:hidden fixed inset-0 z-20 bg-black/70"
        />
      )}

      {/* ─── Sidebar ─────────────────────────────── */}
      <aside
        className={`
          flex flex-col glass-rail border-r border-border transition-all duration-300 shrink-0 z-30
          max-md:fixed max-md:inset-y-0 max-md:left-0
          ${collapsed ? 'w-[70px] max-md:-translate-x-full max-md:invisible' : 'w-[250px]'}
        `}
      >
        {/* Sidebar Header */}
        <div
          className={`h-16 flex items-center border-b border-border transition-all duration-300 relative ${
            collapsed ? 'justify-center px-2' : 'justify-between px-4'
          }`}
        >
          {!collapsed ? (
            <>
              <BrandLockup to="/" size="sidebar" />
              <button
                onClick={() => setCollapsed(true)}
                className="p-1.5 rounded-lg text-text-secondary hover:text-text-primary hover:bg-surface-subtle transition-colors cursor-pointer"
                title="Collapse sidebar"
                aria-label="Collapse sidebar"
              >
                <ChevronLeft size={18} />
              </button>
            </>
          ) : (
            <>
              <BrandLockup to="/" size="lg" collapsed={true} />
              <button
                onClick={() => setCollapsed(false)}
                className="absolute -right-3 top-1/2 -translate-y-1/2 w-6 h-6 bg-surface border border-border rounded-full shadow-xs flex items-center justify-center text-text-secondary hover:text-primary hover:border-primary/40 transition-all cursor-pointer z-20"
                title="Expand sidebar"
                aria-label="Expand sidebar"
              >
                <ChevronLeft size={14} className="rotate-180" />
              </button>
            </>
          )}
        </div>

        {/* Nav Links */}
        <nav className="flex-1 py-3 px-2.5 space-y-0.5 overflow-y-auto">
          {sidebarLinks.map((link) => {
            const active = location.pathname === link.href || (link.href !== '/' && location.pathname.startsWith(link.href));
            return (
              <React.Fragment key={link.label}>
                {link.group && (collapsed
                  ? <div className="mx-3 my-2 border-t border-border first:hidden" />
                  : <p className="side-group">{link.group}</p>)}
                <Link
                  to={link.href}
                  data-active={active}
                  aria-current={active ? 'page' : undefined}
                  className={`side-link group ${collapsed ? 'justify-center' : ''}`}
                  title={collapsed ? link.label : undefined}
                >
                  <span className="side-icon">
                    <link.icon size={16} />
                  </span>
                  {!collapsed && <span className="truncate">{link.label}</span>}
                </Link>
              </React.Fragment>
            );
          })}
        </nav>

        {/* User section */}
        <div className="border-t border-border p-3">
          <div className={`flex items-center gap-3 ${collapsed ? 'justify-center' : ''}`}>
            <button
              type="button"
              onClick={() => setAvatarPickerOpen(true)}
              className="shrink-0 rounded-full ring-2 ring-border hover:ring-primary transition-all cursor-pointer"
              title="Change avatar"
              aria-label="Change avatar"
            >
              <AvatarFace avatar={avatar} name={userName} size={34} />
            </button>
            {!collapsed && (
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium text-text-primary truncate">{userName}</p>
                <p className="text-xs text-text-secondary truncate">{userEmail}</p>
              </div>
            )}
          </div>
        </div>
      </aside>

      {/* ─── Main Content ────────────────────────── */}
      <div className="flex-1 flex flex-col overflow-hidden">
        {/* Topbar */}
        <header className="h-16 glass border-b border-border flex items-center justify-between px-4 sm:px-6 shrink-0">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setCollapsed(!collapsed)}
              className="md:hidden p-1.5 rounded-lg text-text-secondary hover:text-text-primary hover:bg-surface-subtle transition-colors cursor-pointer"
              title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
              aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            >
              <Menu size={20} />
            </button>
            <span className="eyebrow">{pageTitle}</span>
          </div>

          <div className="flex items-center gap-3 sm:gap-4">
            <ThemeToggle />
            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              className="flex items-center gap-2 rounded-lg border border-border bg-surface px-3 py-1.5 text-xs text-text-muted hover:border-primary/50 hover:text-text-primary transition-colors cursor-pointer"
              aria-label="Search and jump to"
              aria-keyshortcuts="Control+K Meta+K"
            >
              <Search size={14} />
              <span className="hidden lg:inline">Search or jump to…</span>
              <kbd className="hidden sm:inline rounded border border-border px-1.5 py-0.5 font-mono text-[10px]">Ctrl K</kbd>
            </button>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setAvatarPickerOpen(true)}
                className="rounded-full p-0.5 bg-primary shadow-xs hover:scale-105 transition-transform cursor-pointer"
                title="Change avatar"
                aria-label="Change avatar"
              >
                <AvatarFace avatar={avatar} name={userName} size={34} />
              </button>
              <div className="hidden lg:block">
                <p className="text-sm font-semibold text-text-primary leading-tight">{userName}</p>
                <p className="text-xs text-text-secondary">Enterprise Plan</p>
              </div>
            </div>
            <div className="w-px h-6 bg-border"></div>
            <button 
              onClick={() => setShowLogoutConfirm(true)}
              className="flex items-center gap-2 p-2 rounded-lg text-text-secondary hover:bg-red-50 hover:text-red-600 transition-colors cursor-pointer"
              title="Log out"
              aria-label="Log out"
            >
              <LogOut size={18} />
              <span className="hidden sm:inline text-xs font-medium">Log Out</span>
            </button>
          </div>
        </header>

        <ConnectionBanner />

        {/* Page Content */}
        <main id="main-content" className="aurora flex-1 overflow-y-auto p-4 sm:p-6">
          {children}
        </main>
      </div>

      {palette}

      {avatarPickerOpen && (
        <AvatarPicker user={user} name={userName} onClose={() => setAvatarPickerOpen(false)} />
      )}

      {/* ─── LOGOUT CONFIRMATION MODAL ─── */}
      {showLogoutConfirm && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs animate-in fade-in duration-200">
          <div className="bg-surface rounded-2xl p-6 sm:p-8 max-w-md w-full shadow-xl border border-border animate-in zoom-in-95 duration-200">
            <div className="w-12 h-12 bg-red-50 rounded-xl flex items-center justify-center text-red-600 mx-auto mb-4 border border-red-100">
              <AlertTriangle size={24} />
            </div>
            <h2 className="text-xl font-bold text-text-primary text-center mb-2 tracking-tight">End Session?</h2>
            <p className="text-sm text-text-secondary text-center mb-6 leading-relaxed">
              Are you sure you want to log out? Your active agent configurations will be preserved, but you will need to sign in again to access Meridian – Nova.
            </p>
            <div className="flex gap-3">
              <Button
                variant="secondary"
                onClick={() => setShowLogoutConfirm(false)}
                className="flex-1"
              >
                Cancel
              </Button>
              <Button
                variant="danger"
                onClick={handleConfirmLogout}
                className="flex-1"
              >
                Log Out
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
