import { loginSecondaryButtonStyle } from "./login-style-tokens";

export interface EmailVerificationPanelProps {
  message: string;
  email: string;
  onBackToSignIn: () => void;
}

export function EmailVerificationPanel({ message, email, onBackToSignIn }: EmailVerificationPanelProps) {
  return (
    <div style={{ display: "grid", gap: "0.8rem" }}>
      <p
        role="status"
        aria-live="polite"
        style={{
          fontFamily: "'IM Fell English', Georgia, serif",
          fontSize: "0.88rem",
          color: "#1a472a",
          textAlign: "center",
          margin: 0,
          lineHeight: 1.5,
        }}
      >
        {message}
        {email ? (
          <>
            <br />
            <strong>{email}</strong>
          </>
        ) : null}
      </p>
      <button
        type="button"
        onClick={onBackToSignIn}
        style={loginSecondaryButtonStyle}
      >
        Back to sign in
      </button>
    </div>
  );
}
