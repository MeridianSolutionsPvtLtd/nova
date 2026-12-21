import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { useAuth } from './AuthContext';
import {
  apiGetMcpTemplates,
  apiGetMcpConnections,
  apiGetMcpConnection,
  apiGetBuilderTools,
  apiCreateMcpConnection,
  apiDeleteMcpConnection,
  apiValidateMcpConnection,
  apiReconnectMcpConnection,
  apiSelectMcpTools,
  apiUpdateMcpConnectionTools,
  apiStartMcpOAuth,
  apiCompleteMcpOAuth,
  collapseConnectionVersions,
  compareSemver,
} from '../services/api';

// Newest-first ordering for connection versions.
const compareVersionsDesc = (a, b) => compareSemver(b, a);

const McpContext = createContext();

export const useMcp = () => {
  const context = useContext(McpContext);
  if (!context) {
    throw new Error('useMcp must be used within an McpProvider');
  }
  return context;
};

export const McpProvider = ({ children }) => {
  const { isAuthenticated } = useAuth();

  const [templates, setTemplates] = useState([]);
  const [connections, setConnections] = useState([]);
  // Every non-retired version of every connection (updates create successor versions).
  const [connectionVersions, setConnectionVersions] = useState([]);
  const [builderTools, setBuilderTools] = useState([]);
  const [builderToolsLoading, setBuilderToolsLoading] = useState(false);
  const [builderToolsError, setBuilderToolsError] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  // ─── Fetch Templates ─────────────────────────────────────────
  const fetchTemplates = useCallback(async () => {
    if (!isAuthenticated) return [];
    try {
      const data = await apiGetMcpTemplates();
      const list = Array.isArray(data) ? data : (data?.items || data?.templates || []);
      setTemplates(list);
      return list;
    } catch (err) {
      console.error('Failed to fetch MCP templates:', err);
      return [];
    }
  }, [isAuthenticated]);

  // ─── Fetch User Connections ──────────────────────────────────
  const fetchConnections = useCallback(async () => {
    if (!isAuthenticated) return [];
    try {
      const data = await apiGetMcpConnections();
      const list = Array.isArray(data) ? data : (data?.items || data?.connections || []);
      const collapsed = collapseConnectionVersions(list);
      setConnectionVersions(list);
      setConnections(collapsed);
      return collapsed;
    } catch (err) {
      console.error('Failed to fetch MCP connections:', err);
      return [];
    }
  }, [isAuthenticated]);

  // ─── Fetch Builder Tools ─────────────────────────────────────
  const fetchBuilderTools = useCallback(async () => {
    if (!isAuthenticated) return [];
    setBuilderToolsLoading(true);
    setBuilderToolsError(null);
    try {
      const data = await apiGetBuilderTools();
      const list = Array.isArray(data) ? data : (data?.items || data?.tools || []);
      setBuilderTools(list);
      setBuilderToolsError(null);
      return list;
    } catch (err) {
      console.error('Failed to fetch builder tools:', err);
      const errMsg = err?.message || 'Failed to fetch builder tools';
      setBuilderToolsError(errMsg);
      throw err;
    } finally {
      setBuilderToolsLoading(false);
    }
  }, [isAuthenticated]);

  // ─── Initial Load ────────────────────────────────────────────
  useEffect(() => {
    let isMounted = true;

    async function loadInitialData() {
      if (!isAuthenticated) {
        setTemplates([]);
        setConnections([]);
        setConnectionVersions([]);
        setBuilderTools([]);
        setBuilderToolsError(null);
        setError(null);
        return;
      }

      setLoading(true);
      setError(null);

      try {
        await Promise.allSettled([
          fetchTemplates(),
          fetchConnections(),
          fetchBuilderTools(),
        ]);
      } catch (err) {
        if (isMounted) {
          setError(err?.message || 'Failed to initialize MCP services');
        }
      } finally {
        if (isMounted) {
          setLoading(false);
        }
      }
    }

    loadInitialData();

    return () => {
      isMounted = false;
    };
  }, [isAuthenticated, fetchTemplates, fetchConnections, fetchBuilderTools]);

  // ─── Mutation Operations ─────────────────────────────────────
  const createConnection = useCallback(async (payload) => {
    setError(null);
    const result = await apiCreateMcpConnection(payload);
    // Refresh connections and builder tools in background
    await Promise.allSettled([fetchConnections(), fetchBuilderTools()]);
    return result;
  }, [fetchConnections, fetchBuilderTools]);

  const startOAuth = useCallback(async (payload) => {
    setError(null);
    return await apiStartMcpOAuth(payload);
  }, []);

  const completeOAuth = useCallback(async (params) => {
    setError(null);
    const result = await apiCompleteMcpOAuth(params);
    await Promise.allSettled([fetchConnections(), fetchBuilderTools()]);
    return result;
  }, [fetchConnections, fetchBuilderTools]);

  const deleteConnection = useCallback(async (connectionId, version = '1.0.0') => {
    setError(null);
    const targetId = connectionId;

    // Updating tools creates successor versions; disconnecting must retire all of
    // them (newest first) or the previous version would reappear in the list.
    const versionsToRetire = Array.from(new Set([
      ...connectionVersions
        .filter((c) => c.connection_id === targetId)
        .map((c) => c.version),
      version || '1.0.0',
    ]));
    versionsToRetire.sort((a, b) => compareVersionsDesc(a, b));

    // Optimistically remove from state
    setConnections((prev) => prev.filter((c) => c.connection_id !== targetId));

    try {
      for (const v of versionsToRetire) {
        await apiDeleteMcpConnection(targetId, v);
      }
    } catch (err) {
      // Rollback on failure by refetching
      await fetchConnections();
      throw err;
    }

    await Promise.allSettled([fetchConnections(), fetchBuilderTools()]);
    return true;
  }, [connectionVersions, fetchConnections, fetchBuilderTools]);

  const validateConnection = useCallback(async (connectionId, version = '1.0.0') => {
    setError(null);
    const targetId = connectionId;
    const targetVersion = version || '1.0.0';

    const result = await apiValidateMcpConnection(targetId, targetVersion);
    await fetchConnections();
    return result;
  }, [fetchConnections]);

  const reconnectConnection = useCallback(async (connectionId, version = '1.0.0', payload = {}) => {
    setError(null);
    const targetId = connectionId;
    const targetVersion = version || '1.0.0';

    const result = await apiReconnectMcpConnection(targetId, targetVersion, payload);
    await Promise.allSettled([fetchConnections(), fetchBuilderTools()]);
    return result;
  }, [fetchConnections, fetchBuilderTools]);

  const updateSelectedTools = useCallback(async (connectionId, version = '1.0.0', toolNames = []) => {
    setError(null);
    const targetId = connectionId;
    const targetVersion = version || '1.0.0';

    const result = await apiSelectMcpTools(targetId, targetVersion, toolNames);
    await Promise.allSettled([fetchConnections(), fetchBuilderTools()]);
    return result;
  }, [fetchConnections, fetchBuilderTools]);

  /**
   * "Update" action for an existing connection: creates a successor version (when the
   * shown version is active), selects the complete desired tool set on it, then
   * refreshes connections and the Agent Builder tool catalog.
   * Reuses a leftover draft successor from an interrupted attempt instead of creating another.
   */
  const updateConnectionTools = useCallback(async (connection, toolNames = [], options = {}) => {
    setError(null);
    const connectionId = connection?.connection_id;
    const sourceVersion = connection?.version;
    const sourceStatus = connection?.status;

    // Find any existing draft successor that is strictly newer than the source version.
    const reusableDraft = connectionVersions
      .filter((c) => c.connection_id === connectionId
        && c.status === 'draft'
        && compareSemver(c.version, sourceVersion) > 0)
      .sort((a, b) => compareSemver(b.version, a.version))[0];

    const result = await apiUpdateMcpConnectionTools(
      connectionId,
      sourceVersion,
      sourceStatus,
      toolNames,
      {
        connection,
        draftVersion: options.draftVersion || reusableDraft?.version,
        onProgress: options.onProgress,
      },
    );
    // The new tools are active in the catalog now; refresh both views.
    await Promise.allSettled([fetchConnections(), fetchBuilderTools()]);
    return result;
  }, [connectionVersions, fetchConnections, fetchBuilderTools]);

  const value = {
    templates,
    connections,
    builderTools,
    builderToolsLoading,
    builderToolsError,
    loading,
    error,
    fetchTemplates,
    fetchConnections,
    fetchBuilderTools,
    createConnection,
    startOAuth,
    completeOAuth,
    deleteConnection,
    validateConnection,
    reconnectConnection,
    updateSelectedTools,
    updateConnectionTools,
  };

  return (
    <McpContext.Provider value={value}>
      {children}
    </McpContext.Provider>
  );
};
