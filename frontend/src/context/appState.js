import { createContext, useContext, useMemo, useCallback, useState } from 'react';

// Action types
export const ActionTypes = {
    SET_USER: 'SET_USER',
    LOGOUT: 'LOGOUT',
    SET_THEME: 'SET_THEME',
    TOGGLE_SIDEBAR: 'TOGGLE_SIDEBAR',
    SET_ACTIVE_ROOM: 'SET_ACTIVE_ROOM',
    ADD_NOTIFICATION: 'ADD_NOTIFICATION',
    REMOVE_NOTIFICATION: 'REMOVE_NOTIFICATION',
    CLEAR_NOTIFICATIONS: 'CLEAR_NOTIFICATIONS',
    UPDATE_PREFERENCES: 'UPDATE_PREFERENCES',
    RESET_STATE: 'RESET_STATE',
};

// Create contexts
export const StateContext = createContext(null);
export const DispatchContext = createContext(null);
export const ActionsContext = createContext(null);

/**
 * Hook to get entire state - use sparingly as it subscribes to all changes
 */
export const useAppState = () => {
    const context = useContext(StateContext);
    if (context === null) {
        throw new Error('useAppState must be used within an AppProvider');
    }
    return context;
};

/**
 * Hook to get dispatch function directly
 */
export const useAppDispatch = () => {
    const context = useContext(DispatchContext);
    if (context === null) {
        throw new Error('useAppDispatch must be used within an AppProvider');
    }
    return context;
};

/**
 * Hook to get memoized action creators
 */
export const useAppActions = () => {
    const context = useContext(ActionsContext);
    if (context === null) {
        throw new Error('useAppActions must be used within an AppProvider');
    }
    return context;
};

// Keep a stable reference when a custom comparison says the slice is unchanged.
export const useAppSelector = (selector, equalityFn = Object.is) => {
    const value = selector(useAppState());
    const [selection, setSelection] = useState(() => value);
    if (equalityFn === Object.is) return value;
    if (!equalityFn(selection, value)) {
        setSelection(() => value);
        return value;
    }
    return selection;
};

/**
 * Convenience hooks for common state slices
 */
export const useUser = () => useAppSelector(state => state.user);
export const useTheme = () => useAppSelector(state => state.theme);
export const useSidebarOpen = () => useAppSelector(state => state.sidebarOpen);
export const useActiveRoom = () => useAppSelector(state => state.activeRoom);
export const useNotifications = () => useAppSelector(state => state.notifications);
export const usePreferences = () => useAppSelector(state => state.preferences);

/**
 * Hook for user authentication state (App-level, use AuthContext's useAuth for actual auth)
 * @deprecated Use useAuth from AuthContext.jsx instead
 */
export const useAppAuth = () => {
    const user = useUser();
    const { setUser, logout } = useAppActions();

    const isAuthenticated = useMemo(() => !!user, [user]);

    return {
        user,
        isAuthenticated,
        setUser,
        logout,
    };
};

/**
 * Hook for theme management
 */
export const useThemeManager = () => {
    const theme = useTheme();
    const { setTheme } = useAppActions();

    const toggleTheme = useCallback(() => {
        setTheme(theme === 'dark' ? 'light' : 'dark');
    }, [theme, setTheme]);

    const isDark = theme === 'dark';

    return {
        theme,
        isDark,
        setTheme,
        toggleTheme,
    };
};

/**
 * Hook for notifications
 */
export const useNotificationManager = () => {
    const notifications = useNotifications();
    const { addNotification, removeNotification, clearNotifications } = useAppActions();

    const notify = useCallback((message, type = 'info', duration = 5000) => {
        const id = crypto.randomUUID();
        addNotification({ id, message, type });

        if (duration > 0) {
            setTimeout(() => removeNotification(id), duration);
        }

        return id;
    }, [addNotification, removeNotification]);

    return {
        notifications,
        notify,
        success: (msg, duration) => notify(msg, 'success', duration),
        error: (msg, duration) => notify(msg, 'error', duration),
        warning: (msg, duration) => notify(msg, 'warning', duration),
        info: (msg, duration) => notify(msg, 'info', duration),
        remove: removeNotification,
        clear: clearNotifications,
    };
};
