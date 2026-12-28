import { useState } from 'react';
import { Link, NavLink, Outlet, useNavigate, useParams } from 'react-router-dom';
import {
  FileText,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquare,
  Plus,
  Settings,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useConversations } from '../context/ConversationsContext';
import { useSocket } from '../context/SocketContext';

export function AppLayout() {
  const { user, logout } = useAuth();
  const { isConnected } = useSocket();
  const { conversations, deleteConversation } = useConversations();
  const navigate = useNavigate();
  const { conversationId } = useParams();
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  const handleNewChat = () => {
    setSidebarOpen(false);
    navigate('/chat');
  };

  const handleDeleteConversation = async (e: React.MouseEvent, id: string) => {
    e.preventDefault();
    e.stopPropagation();
    await deleteConversation(id);
    if (conversationId === id) {
      navigate('/chat');
    }
  };

  const navClass = ({ isActive }: { isActive: boolean }) =>
    `flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition ${
      isActive
        ? 'bg-indigo-600/20 text-indigo-200 ring-1 ring-indigo-500/30'
        : 'text-slate-300 hover:bg-slate-800/70 hover:text-white'
    }`;

  const sidebarContent = (
    <div className="flex h-full flex-col bg-slate-950 text-slate-100">
      {/* Brand */}
      <div className="flex items-center justify-between border-b border-slate-800/80 px-4 py-4">
        <Link to="/dashboard" className="flex items-center gap-2.5" onClick={() => setSidebarOpen(false)}>
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-indigo-500 to-violet-600 text-white shadow">
            <Sparkles className="h-4 w-4" />
          </div>
          <div>
            <p className="text-sm font-semibold leading-none tracking-tight">RAG Assistant</p>
            <p className="mt-1 flex items-center gap-1.5 text-[11px] text-slate-400">
              <span
                className={`inline-block h-1.5 w-1.5 rounded-full ${
                  isConnected ? 'bg-emerald-400' : 'bg-amber-400'
                }`}
              />
              {isConnected ? 'Live sync connected' : 'Connecting...'}
            </p>
          </div>
        </Link>
        <button
          type="button"
          className="rounded-md p-1 text-slate-400 hover:bg-slate-800 hover:text-white lg:hidden"
          onClick={() => setSidebarOpen(false)}
          aria-label="Close sidebar"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {/* New Chat Button */}
      <div className="p-3">
        <button
          type="button"
          onClick={handleNewChat}
          className="flex w-full items-center justify-center gap-2 rounded-lg bg-indigo-600 px-3 py-2.5 text-sm font-medium text-white shadow-sm transition hover:bg-indigo-500"
        >
          <Plus className="h-4 w-4" />
          New Chat
        </button>
      </div>

      {/* Main Nav */}
      <nav className="space-y-1 px-3">
        <NavLink to="/dashboard" className={navClass} onClick={() => setSidebarOpen(false)}>
          <LayoutDashboard className="h-4 w-4" />
          Dashboard
        </NavLink>
        <NavLink to="/documents" className={navClass} onClick={() => setSidebarOpen(false)}>
          <FileText className="h-4 w-4" />
          Documents
        </NavLink>
        <NavLink to="/settings" className={navClass} onClick={() => setSidebarOpen(false)}>
          <Settings className="h-4 w-4" />
          Settings &amp; Health
        </NavLink>
      </nav>

      {/* Conversation History */}
      <div className="mt-5 flex min-h-0 flex-1 flex-col border-t border-slate-800/80 px-3 pt-4">
        <p className="mb-2 px-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
          Conversations
        </p>
        <div className="flex-1 space-y-1 overflow-y-auto pr-1">
          {conversations.length === 0 ? (
            <p className="px-2 py-3 text-xs text-slate-500">No conversations yet.</p>
          ) : (
            conversations.map((conv) => (
              <Link
                key={conv.id}
                to={`/chat/${conv.id}`}
                onClick={() => setSidebarOpen(false)}
                className={`group flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-xs transition ${
                  conversationId === conv.id
                    ? 'bg-slate-800 text-white'
                    : 'text-slate-300 hover:bg-slate-900 hover:text-white'
                }`}
              >
                <span className="flex min-w-0 items-center gap-2">
                  <MessageSquare className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                  <span className="truncate">{conv.title}</span>
                </span>
                <button
                  type="button"
                  onClick={(e) => void handleDeleteConversation(e, conv.id)}
                  className="hidden rounded p-1 text-slate-500 hover:bg-rose-500/15 hover:text-rose-400 group-hover:block"
                  title="Delete conversation"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </Link>
            ))
          )}
        </div>
      </div>

      {/* User Footer */}
      <div className="border-t border-slate-800/80 p-3">
        <div className="flex items-center justify-between gap-2 rounded-lg bg-slate-900/80 px-3 py-2.5">
          <div className="min-w-0">
            <p className="truncate text-xs font-semibold text-slate-100">{user?.name}</p>
            <p className="truncate text-[11px] text-slate-400">{user?.email}</p>
          </div>
          <button
            type="button"
            onClick={() => void handleLogout()}
            className="rounded-md p-1.5 text-slate-400 transition hover:bg-slate-800 hover:text-rose-300"
            title="Log out"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex h-screen overflow-hidden bg-slate-950 text-slate-100">
      {/* Desktop Sidebar */}
      <aside className="hidden w-64 shrink-0 border-r border-slate-800/80 lg:block">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {sidebarOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/60 backdrop-blur-sm"
            onClick={() => setSidebarOpen(false)}
          />
          <aside className="relative z-10 w-64 border-r border-slate-800 shadow-xl">
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Mobile Topbar */}
        <header className="flex items-center justify-between border-b border-slate-800/80 bg-slate-950 px-4 py-3 lg:hidden">
          <button
            type="button"
            onClick={() => setSidebarOpen(true)}
            className="rounded-lg p-1.5 text-slate-300 hover:bg-slate-800"
            aria-label="Open sidebar"
          >
            <Menu className="h-5 w-5" />
          </button>
          <span className="text-sm font-semibold">RAG Assistant</span>
          <button
            type="button"
            onClick={handleNewChat}
            className="rounded-lg p-1.5 text-indigo-400 hover:bg-slate-800"
            aria-label="New chat"
          >
            <Plus className="h-5 w-5" />
          </button>
        </header>

        <main className="min-h-0 flex-1 overflow-y-auto bg-slate-950">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
