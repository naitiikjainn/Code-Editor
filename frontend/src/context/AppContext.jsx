import { useReducer, useMemo } from 'react';
import { StateContext, DispatchContext, ActionsContext, ActionTypes } from './appState';

const initialState = {
    user: null,
    theme: 'dark',
    sidebarOpen: true,
    activeRoom: null,
    notifications: [],
    preferences: {
        fontSize: 14,
        tabSize: 4,
        autoSave: true,
        minimap: true,
        wordWrap: 'on',
    },
};

// Reducer
const appReducer = (state, action) => {
    switch (action.type) {
        case ActionTypes.SET_USER:
            return { ...state, user: action.payload };
        
        case ActionTypes.LOGOUT:
            localStorage.removeItem('token');
            return { ...state, user: null, activeRoom: null };
        
        case ActionTypes.SET_THEME:
            localStorage.setItem('theme', action.payload);
            return { ...state, theme: action.payload };
        
        case ActionTypes.TOGGLE_SIDEBAR:
            return { ...state, sidebarOpen: !state.sidebarOpen };
        
        case ActionTypes.SET_ACTIVE_ROOM:
            return { ...state, activeRoom: action.payload };
        
        case ActionTypes.ADD_NOTIFICATION:
            return {
                ...state,
                notifications: [
                    ...state.notifications,
                    { id: Date.now(), ...action.payload },
                ].slice(-10), // Keep last 10 notifications
            };
        
        case ActionTypes.REMOVE_NOTIFICATION:
            return {
                ...state,
                notifications: state.notifications.filter(n => n.id !== action.payload),
            };
        
        case ActionTypes.CLEAR_NOTIFICATIONS:
            return { ...state, notifications: [] };
        
        case ActionTypes.UPDATE_PREFERENCES: {
            const newPreferences = { ...state.preferences, ...action.payload };
            localStorage.setItem('preferences', JSON.stringify(newPreferences));
            return { ...state, preferences: newPreferences };
        }
        
        case ActionTypes.RESET_STATE:
            return initialState;
        
        default:
            return state;
    }
};

/**
 * Load initial state from localStorage
 */
const loadInitialState = () => {
    try {
        const saved = JSON.parse(localStorage.getItem('preferences') || '{}');
        return {
            ...initialState,
            theme: localStorage.getItem('theme') || initialState.theme,
            preferences: { ...initialState.preferences, ...saved },
        };
    } catch {
        return initialState;
    }
};

/**
 * App Provider - wraps the app with state management
 */
export const AppProvider = ({ children }) => {
    const [state, dispatch] = useReducer(appReducer, null, loadInitialState);

    // Memoize action creators
    const actions = useMemo(() => ({
        setUser: (user) => dispatch({ type: ActionTypes.SET_USER, payload: user }),
        logout: () => dispatch({ type: ActionTypes.LOGOUT }),
        setTheme: (theme) => dispatch({ type: ActionTypes.SET_THEME, payload: theme }),
        toggleSidebar: () => dispatch({ type: ActionTypes.TOGGLE_SIDEBAR }),
        setActiveRoom: (room) => dispatch({ type: ActionTypes.SET_ACTIVE_ROOM, payload: room }),
        addNotification: (notification) => dispatch({ type: ActionTypes.ADD_NOTIFICATION, payload: notification }),
        removeNotification: (id) => dispatch({ type: ActionTypes.REMOVE_NOTIFICATION, payload: id }),
        clearNotifications: () => dispatch({ type: ActionTypes.CLEAR_NOTIFICATIONS }),
        updatePreferences: (prefs) => dispatch({ type: ActionTypes.UPDATE_PREFERENCES, payload: prefs }),
        resetState: () => dispatch({ type: ActionTypes.RESET_STATE }),
    }), []);

    return (
        <StateContext.Provider value={state}>
            <DispatchContext.Provider value={dispatch}>
                <ActionsContext.Provider value={actions}>
                    {children}
                </ActionsContext.Provider>
            </DispatchContext.Provider>
        </StateContext.Provider>
    );
};

export default AppProvider;
