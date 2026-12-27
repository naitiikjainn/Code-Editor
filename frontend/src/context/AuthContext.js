import { createContext, useContext } from "react";

// Default context value to prevent crashes during HMR
const defaultContextValue = {
  user: null,
  loading: true,
  login: () => {},
  logout: () => {},
  fetchWithAuth: () => Promise.resolve(new Response()),
  handleOAuthCallback: () => {},
  refreshAccessToken: () => Promise.resolve(null),
  needsUsername: false,
  setUsername: () => Promise.resolve()
};

export const AuthContext = createContext(defaultContextValue);

export const useAuth = () => useContext(AuthContext);
