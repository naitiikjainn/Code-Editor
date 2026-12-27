import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { Loader2, CheckCircle, XCircle, AlertTriangle } from "lucide-react";

export default function OAuthCallback() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { handleOAuthCallback } = useAuth();
  const token = searchParams.get("token");
  const refreshToken = searchParams.get("refresh");
  const providerError = searchParams.get("error");
  const [result, setResult] = useState(null);
  const errors = {
    no_code: "Authorization was cancelled or failed.",
    no_email: "Could not get email from provider. Please try again.",
    token_exchange_failed: "Failed to complete authentication. Please try again.",
    server_error: "Server error occurred. Please try again later.",
    access_denied: "Access was denied. Please try again."
  };
  const invalid = providerError || !token || !refreshToken;
  const status = invalid ? "error" : result?.status || "processing";
  const message = invalid
    ? (Object.hasOwn(errors, providerError) ? errors[providerError] : "Invalid callback. Please try signing in again.")
    : result?.message || "Processing login...";

  useEffect(() => {
    if (invalid) return;
    let cancelled = false;
    let redirect;
    handleOAuthCallback(token, refreshToken).then(() => {
      if (cancelled) return;
      setResult({ status: "success", message: "Login successful! Redirecting..." });
      redirect = setTimeout(() => {
        const path = localStorage.getItem("codeplay_return_to") || "/";
        localStorage.removeItem("codeplay_return_to");
        navigate(/^\/(?![/\\])/.test(path) ? path : "/", { replace: true });
      }, 500);
    }).catch(() => {
      if (!cancelled) setResult({ status: "error", message: "Could not load your profile. Please sign in again." });
    });
    return () => {
      cancelled = true;
      clearTimeout(redirect);
    };
  }, [invalid, token, refreshToken, navigate, handleOAuthCallback]);

  return (
    <div style={{
      minHeight: "100vh",
      background: "linear-gradient(135deg, #0f0f0f 0%, #1a1a2e 50%, #16213e 100%)",
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
      fontFamily: "'Inter', sans-serif"
    }}>
      <div style={{
        background: "rgba(30, 30, 30, 0.95)",
        borderRadius: "16px",
        padding: "40px 50px",
        textAlign: "center",
        border: "1px solid rgba(255,255,255,0.1)",
        boxShadow: "0 20px 60px rgba(0,0,0,0.5)",
        minWidth: "350px"
      }}>
        {/* Icon */}
        <div style={{ marginBottom: "24px" }}>
          {status === "processing" && (
            <Loader2 
              size={48} 
              className="animate-spin" 
              style={{ color: "#8b5cf6" }} 
            />
          )}
          {status === "success" && (
            <CheckCircle 
              size={48} 
              style={{ color: "#4ade80" }} 
            />
          )}
          {status === "error" && (
            <XCircle 
              size={48} 
              style={{ color: "#ef5350" }} 
            />
          )}
        </div>

        {/* Title */}
        <h2 style={{ 
          color: "#fff", 
          fontSize: "20px", 
          fontWeight: "600",
          marginBottom: "12px"
        }}>
          {status === "processing" && "Signing you in..."}
          {status === "success" && "Welcome!"}
          {status === "error" && "Authentication Failed"}
        </h2>

        {/* Message */}
        <p style={{ 
          color: "#888", 
          fontSize: "14px",
          marginBottom: "24px" 
        }}>
          {message}
        </p>

        {/* Error Actions */}
        {status === "error" && (
          <div style={{ display: "flex", gap: "12px", justifyContent: "center" }}>
            <button
              onClick={() => navigate("/", { replace: true })}
              style={{
                background: "rgba(255,255,255,0.1)",
                color: "#fff",
                border: "none",
                padding: "10px 20px",
                borderRadius: "8px",
                cursor: "pointer",
                fontSize: "14px",
                fontWeight: "500",
                transition: "background 0.2s"
              }}
              onMouseEnter={(e) => e.target.style.background = "rgba(255,255,255,0.15)"}
              onMouseLeave={(e) => e.target.style.background = "rgba(255,255,255,0.1)"}
            >
              Go Home
            </button>
            <button
              onClick={() => window.history.back()}
              style={{
                background: "linear-gradient(135deg, #8b5cf6, #6366f1)",
                color: "#fff",
                border: "none",
                padding: "10px 20px",
                borderRadius: "8px",
                cursor: "pointer",
                fontSize: "14px",
                fontWeight: "500",
                boxShadow: "0 4px 12px rgba(139, 92, 246, 0.3)"
              }}
            >
              Try Again
            </button>
          </div>
        )}

        {/* Processing indicator */}
        {status === "processing" && (
          <div style={{ 
            display: "flex", 
            alignItems: "center", 
            justifyContent: "center",
            gap: "8px",
            color: "#666",
            fontSize: "12px"
          }}>
            <AlertTriangle size={14} />
            <span>Please wait, do not close this window</span>
          </div>
        )}
      </div>

      {/* Animated background effect */}
      <style>{`
        @keyframes spin {
          from { transform: rotate(0deg); }
          to { transform: rotate(360deg); }
        }
        .animate-spin {
          animation: spin 1s linear infinite;
        }
      `}</style>
    </div>
  );
}
