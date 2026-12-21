import React, { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Settings as SettingsIcon, User, Shield } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import Card from '../components/Card';

export default function Settings({ defaultTab = 'account' }) {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialTab = searchParams.get('tab') || defaultTab || 'account';
  const [activeTab, setActiveTab] = useState(
    ['account', 'security'].includes(initialTab) ? initialTab : 'account'
  );
  const { user } = useAuth();

  const handleTabChange = (tabId) => {
    setActiveTab(tabId);
    setSearchParams({ tab: tabId });
  };

  const tabs = [
    { id: 'account', label: 'Account Profile', icon: User },
    { id: 'security', label: 'Security & Access', icon: Shield },
  ];

  return (
    <div className="flex-1 overflow-y-auto p-6 lg:p-8">
      <div className="max-w-6xl mx-auto space-y-6">
        {/* Page Title */}
        <div>
          <h1 className="text-2xl font-bold text-text-primary flex items-center gap-2.5">
            <SettingsIcon size={24} className="text-primary" />
            <span>Settings</span>
          </h1>
          <p className="text-sm text-text-secondary mt-1">
            Manage account profile, security controls, and workspace preferences.
          </p>
        </div>

        {/* Tab Navigation */}
        <div className="border-b border-border flex items-center gap-2 overflow-x-auto">
          {tabs.map((tab) => {
            const active = activeTab === tab.id;
            const Icon = tab.icon;
            return (
              <button
                key={tab.id}
                onClick={() => handleTabChange(tab.id)}
                className={`
                  flex items-center gap-2 py-3 px-4 border-b-2 font-medium text-sm transition-all cursor-pointer whitespace-nowrap
                  ${
                    active
                      ? 'border-primary text-primary font-semibold'
                      : 'border-transparent text-text-secondary hover:text-text-primary hover:border-border'
                  }
                `}
              >
                <Icon size={16} />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* Tab Content */}
        <div className="pt-2">
          {activeTab === 'account' && (
            <Card className="p-6 border-border max-w-4xl mx-auto space-y-4">
              <h2 className="text-lg font-bold text-text-primary">User Profile</h2>
              <div className="space-y-3 text-sm text-text-secondary">
                <div>
                  <span className="font-semibold text-text-primary">Name: </span>
                  {user?.name || 'Administrator'}
                </div>
                <div>
                  <span className="font-semibold text-text-primary">Email: </span>
                  {user?.email || 'admin@meridian.com'}
                </div>
                <div>
                  <span className="font-semibold text-text-primary">Role: </span>
                  {user?.is_admin ? 'Platform Administrator' : 'Standard User'}
                </div>
              </div>
            </Card>
          )}

          {activeTab === 'security' && (
            <Card className="p-6 border-border max-w-4xl mx-auto space-y-4">
              <h2 className="text-lg font-bold text-text-primary">Security & Access Controls</h2>
              <p className="text-sm text-text-secondary">
                All platform credentials are encrypted with symmetric Fernet keys at rest.
                Sessions are secured via signed JWT tokens with automatic short-lived token refreshing.
              </p>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
