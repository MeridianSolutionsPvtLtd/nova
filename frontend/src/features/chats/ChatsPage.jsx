import React, { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { PanelLeft } from 'lucide-react';
import { useChats } from './context/ChatsProvider';
import ConversationRail from './components/ConversationRail';
import MessageThread from './components/MessageThread';
import Composer from './components/Composer';
import EmptyState from './components/EmptyState';
import { countUniqueChatFiles } from '../../utils/fileQuotaUtils';

// Orchestrator / route element for /chats and /chats/:chatId. Renders the
// conversation rail + the active thread + composer, and keeps the open chat in
// sync with the URL. Presentational children receive everything via props.
export default function ChatsPage() {
  const { chatId } = useParams();
  const navigate = useNavigate();
  const {
    chats,
    activeChat,
    activeChatId,
    pinnedIds,
    togglePin,
    isLocalHistory,
    isLoadingChats,
    isLoadingActive,
    isSending,
    selectChat,
    createChat,
    removeChat,
    renameChat,
    sendMessage,
  } = useChats();

  const [input, setInput] = useState('');
  const [railOpen, setRailOpen] = useState(false); // small screens only

  useEffect(() => {
    setRailOpen(false);
  }, [chatId]);

  // URL param is the source of truth for which chat is open.
  useEffect(() => {
    if (chatId && chatId !== activeChatId) selectChat(chatId);
  }, [chatId, activeChatId, selectChat]);

  const handleNewChat = async () => {
    const id = await createChat();
    if (id) {
      setInput('');
      navigate(`/chats/${id}`);
    }
  };

  const handleSelect = (id) => {
    if (id !== chatId) navigate(`/chats/${id}`);
  };

  const handleDelete = async (id) => {
    // Leave the URL *before* awaiting the removal when the open chat is the one
    // being deleted. Otherwise removeChat's state flush produces one render that
    // still carries the stale :chatId param, and the sync effect above re-fetches
    // the chat we just deleted (a pointless 404 round-trip).
    if (id === chatId) navigate('/chats');
    await removeChat(id);
  };

  const handleSend = async (text, attachments = []) => {
    setInput('');
    let id = activeChatId;
    if (!id) {
      // Auto-create a conversation on first send from the empty state.
      id = await createChat();
      if (!id) return;
      navigate(`/chats/${id}`);
    }
    await sendMessage(text, id, attachments);
  };

  const messages = activeChat?.messages || [];
  const showThread = messages.length > 0 || isLoadingActive || isSending;
  const existingChatFileCount = countUniqueChatFiles(messages);

  return (
    <div className="flex h-full w-full overflow-hidden">
      {railOpen && (
        <button
          type="button"
          aria-label="Close conversations"
          onClick={() => setRailOpen(false)}
          className="md:hidden fixed inset-0 z-20 bg-black/70"
        />
      )}
      <ConversationRail
        className={railOpen ? 'flex max-md:fixed max-md:inset-y-0 max-md:left-0 max-md:z-30' : 'hidden md:flex'}
        chats={chats}
        activeChatId={activeChatId}
        isLoading={isLoadingChats}
        pinnedIds={pinnedIds}
        isLocalHistory={isLocalHistory}
        onNewChat={handleNewChat}
        onSelect={handleSelect}
        onRename={renameChat}
        onDelete={handleDelete}
        onTogglePin={togglePin}
      />

      <main className="chat-stage flex-1 flex flex-col min-w-0">
        <div className="md:hidden flex shrink-0 items-center gap-2 border-b border-border bg-surface px-3 py-2">
          <button
            type="button"
            onClick={() => setRailOpen(true)}
            className="rounded-lg p-2 text-text-secondary hover:bg-surface-muted hover:text-text-primary cursor-pointer"
            aria-label="Show conversations"
          >
            <PanelLeft size={18} />
          </button>
          <span className="truncate text-sm font-medium">{activeChat?.title || 'New Chat'}</span>
        </div>
        {showThread ? (
          <MessageThread messages={messages} isSending={isSending} isLoading={isLoadingActive} />
        ) : (
          <EmptyState onPick={(s) => setInput(s)} />
        )}
        <Composer
          value={input}
          onChange={setInput}
          onSend={handleSend}
          disabled={isSending}
          chatId={activeChatId}
          existingChatFileCount={existingChatFileCount}
        />
      </main>
    </div>
  );
}
