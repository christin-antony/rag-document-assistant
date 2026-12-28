import {
  createContext,
  ReactNode,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { io, Socket } from 'socket.io-client';
import { tokenStorage } from '../services/storage';
import type { DocumentProcessingEvent } from '../types/api';
import { useAuth } from './AuthContext';

type DocumentEventListener = (event: DocumentProcessingEvent) => void;

interface SocketContextValue {
  socket: Socket | null;
  isConnected: boolean;
  subscribeDocumentEvents: (listener: DocumentEventListener) => () => void;
}

const SocketContext = createContext<SocketContextValue | null>(null);

const DOC_EVENTS: Array<DocumentProcessingEvent['event']> = [
  'document:processing',
  'document:progress',
  'document:completed',
  'document:failed',
];

export function SocketProvider({ children }: { children: ReactNode }) {
  const { isAuthenticated, accessToken } = useAuth();
  const [socket, setSocket] = useState<Socket | null>(null);
  const [isConnected, setIsConnected] = useState(false);
  const listenersRef = useRef<Set<DocumentEventListener>>(new Set());

  const subscribeDocumentEvents = useCallback((listener: DocumentEventListener) => {
    listenersRef.current.add(listener);
    return () => {
      listenersRef.current.delete(listener);
    };
  }, []);

  useEffect(() => {
    if (!isAuthenticated || !accessToken) {
      setSocket((prev) => {
        prev?.disconnect();
        return null;
      });
      setIsConnected(false);
      return;
    }

    const wsUrl = import.meta.env.VITE_WS_URL || undefined;
    const instance = io(wsUrl, {
      auth: (cb) => {
        cb({ token: tokenStorage.getAccessToken() ?? accessToken });
      },
      transports: ['websocket', 'polling'],
      reconnectionAttempts: 10,
      reconnectionDelay: 1500,
    });

    instance.on('connect', () => setIsConnected(true));
    instance.on('disconnect', () => setIsConnected(false));

    for (const evtName of DOC_EVENTS) {
      instance.on(evtName, (payload: DocumentProcessingEvent) => {
        listenersRef.current.forEach((listener) => listener(payload));
      });
    }

    setSocket(instance);

    return () => {
      instance.disconnect();
      setIsConnected(false);
    };
  }, [isAuthenticated, accessToken]);

  return (
    <SocketContext.Provider value={{ socket, isConnected, subscribeDocumentEvents }}>
      {children}
    </SocketContext.Provider>
  );
}

export function useSocket(): SocketContextValue {
  const ctx = useContext(SocketContext);
  if (!ctx) {
    throw new Error('useSocket must be used within SocketProvider');
  }
  return ctx;
}
