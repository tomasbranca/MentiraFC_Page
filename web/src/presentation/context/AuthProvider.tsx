import {
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import type { Session, User } from "@supabase/supabase-js";

import { fetchCurrentAccount } from "../../data/account";
import {
  getCurrentAuthSession,
  onAuthSessionChange,
  signOutFromAuth,
  subscribeToCurrentAccountChanges,
} from "../../data/auth";
import { withDeadline } from "../../lib/withDeadline";
import { reportError } from "../../lib/errors/errorLogger";
import type { AuthNotice, CurrentAccount } from "../../types/auth";
import { AuthContext } from "./AuthContext";

type AuthProviderProps = {
  children: ReactNode;
};

export const AuthProvider = ({ children }: AuthProviderProps) => {
  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [account, setAccount] = useState<CurrentAccount | null>(null);
  const [isAccountLoading, setIsAccountLoading] = useState(false);
  const [accountError, setAccountError] = useState<string | null>(null);
  const [authNotice, setAuthNotice] = useState<AuthNotice>(null);

  const accountRequest = useRef<AbortController | null>(null);
  const currentUserId = useRef<string | undefined>(undefined);

  const resetAccountState = useCallback(() => {
    accountRequest.current?.abort();
    setAccount(null);
    setIsAccountLoading(false);
    setAccountError(null);
  }, []);

  const performSignOut = useCallback(
    async (notice: AuthNotice = null) => {
      setAuthNotice(notice);

      const userId = currentUserId.current;
      if (notice === "banned") {
        resetAccountState();
        setAccountError("Tu cuenta no está activa.");
      }

      try {
        const { error } = await withDeadline(
          signOutFromAuth,
          8000,
          "El cierre de sesión excedió el tiempo límite",
        );
        if (error) throw error;
      } catch (error) {
        reportError(error, {
          scope: "AuthProvider",
          action: "sign_out",
        });
      } finally {
        if (currentUserId.current === userId) {
          currentUserId.current = undefined;
          setSession(null);
          setUser(null);
          resetAccountState();
        }
      }
    },
    [resetAccountState]
  );

  useEffect(() => {
    const controller = new AbortController();
    let receivedSessionEvent = false;

    const applySession = (nextSession: Session | null) => {
      const nextUser = nextSession?.user ?? null;
      if (currentUserId.current !== nextUser?.id) {
        resetAccountState();
        currentUserId.current = nextUser?.id;
        setIsAccountLoading(Boolean(nextUser));
      }
      setSession(nextSession);
      setUser(nextUser);
      setIsLoading(false);
    };

    let unsubscribe: (() => void) | null = null;
    try {
      unsubscribe = onAuthSessionChange((_event, nextSession) => {
        if (controller.signal.aborted) return;
        receivedSessionEvent = true;
        applySession(nextSession);
        if (nextSession) setAuthNotice(null);
      });
    } catch (error) {
      reportError(error, { scope: "AuthProvider", action: "subscribe_session" });
    }

    void withDeadline(
      getCurrentAuthSession,
      8000,
      "La sesión inicial excedió el tiempo límite",
      controller.signal,
    )
      .then(({ session: currentSession, error }) => {
        if (controller.signal.aborted || receivedSessionEvent) return;
        if (error) throw error;
        applySession(currentSession);
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted || receivedSessionEvent) return;
        reportError(error, { scope: "AuthProvider", action: "get_session" });
        applySession(null);
      });

    return () => {
      controller.abort();
      unsubscribe?.();
    };
  }, [resetAccountState]);

  const refreshAccount = useCallback(async () => {
    if (!user) {
      resetAccountState();
      return;
    }

    if (currentUserId.current !== user.id) return;
    accountRequest.current?.abort();
    const controller = new AbortController();
    accountRequest.current = controller;
    setIsAccountLoading(true);
    setAccountError(null);

    try {
      const nextAccount = await withDeadline(
        fetchCurrentAccount,
        8000,
        "La cuenta no respondió a tiempo",
        controller.signal,
      );
      if (controller.signal.aborted) return;

      if (!nextAccount) {
        setAccount(null);
        setAccountError("No pudimos cargar los datos de tu cuenta.");
        return;
      }

      if (!nextAccount.isActive) {
        await performSignOut("banned");
        return;
      }

      setAccount(nextAccount);
    } catch (error) {
      if (controller.signal.aborted) return;
      reportError(error, {
        scope: "AuthProvider",
        action: "fetch_current_account",
      });
      setAccount(null);
      setAccountError("No pudimos cargar los datos de tu cuenta.");
    } finally {
      if (!controller.signal.aborted) setIsAccountLoading(false);
    }
  }, [performSignOut, resetAccountState, user]);

  useEffect(() => {
    if (!user) {
      resetAccountState();
      return;
    }

    void refreshAccount();
    return () => accountRequest.current?.abort();
  }, [refreshAccount, resetAccountState, user]);

  useEffect(() => {
    if (!user) {
      return;
    }

    return subscribeToCurrentAccountChanges(user.id, (isActive) => {
      if (currentUserId.current !== user.id) return;
      if (isActive === false) {
        void performSignOut("banned");
        return;
      }

      void refreshAccount();
    }) ?? undefined;
  }, [performSignOut, refreshAccount, user]);

  const signOut = useCallback(async () => {
    await performSignOut();
  }, [performSignOut]);

  const clearAuthNotice = useCallback(() => {
    setAuthNotice(null);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        session,
        user,
        isLoading,
        account,
        isAccountLoading,
        accountError,
        authNotice,
        signOut,
        clearAuthNotice,
        refreshAccount,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};
