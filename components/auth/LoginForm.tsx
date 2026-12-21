"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { Provider } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/client";
import { CREATOR_LOGIN_ENABLED } from "@/lib/feature-flags/regulatory";
import {
  getTurnstileApi,
  resolveAuthRedirectBase,
  safeNextPath,
} from "@/components/auth/login-form-utils";
import {
  CreatorAccessSection,
  CreatorLoginDisabledScreen,
  CreatorOnboardingNoticeDialog,
  EmailModeDivider,
  EmailPasswordForm,
  EmailVerificationPanel,
  GuestAccessSection,
  LoginAlerts,
  LoginFooterLinks,
  LoginLegalNotice,
  LoginShell,
  OAuthButtons,
  getRedirectBaseErrorMessage,
  signInWithOAuthRedirect,
  submitEmailPasswordAuth,
  type EmailPasswordAuthRequest,
  LOGIN_TEXT_MUTED,
  loginWarningTextStyle,
} from "@/components/auth/login";
import {
  accountReadyMessage,
  emailNotActivatedMessage,
  emailVerificationMessage,
} from "@/components/auth/login/login-copy";

/**
 * OAuth / email-verification `redirect_to` must match this tab exactly (scheme + host + port).
 * PKCE stores the code verifier in cookies for that origin; if `redirectTo` points elsewhere
 * (e.g. server hinted `http://localhost:3000` while you use a LAN IP), Supabase sends you
 * to the wrong host, the exchange fails, and you can end up on production with no session.
 *
 * In the browser we always use `window.location.origin` so the address bar wins.
 */

export interface LoginFormProps {
  /** From server: OAuth/email-verification return origin (dev defaults to http://localhost:3000). */
  authRedirectBaseFromServer?: string;
  audience?: "subscriber" | "creator";
  /** From `?next=` - passed by the server page to avoid `useSearchParams` + Suspense chunk issues in dev. */
  initialNext?: string | null;
  initialAuthError?: string | null;
  /** From `?reason=session_expired` after max session age. */
  initialSessionExpired?: boolean;
  /** From `?error=oauth_browser` - PKCE verifier missing (wrong browser / app). */
  initialOauthBrowserError?: boolean;
  /** CSP nonce from middleware (`x-nonce`) for Turnstile script. */
  cspNonce?: string;
}

export function LoginForm({
  authRedirectBaseFromServer = "",
  audience = "subscriber",
  initialNext = null,
  initialAuthError = null,
  initialSessionExpired = false,
  initialOauthBrowserError = false,
  cspNonce = "",
}: LoginFormProps) {
  const nextPath = useMemo(() => safeNextPath(initialNext ?? null), [initialNext]);
  const authError = initialAuthError;

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [emailMode, setEmailMode] = useState<"sign_in" | "sign_up">("sign_in");
  const [birthDate, setBirthDate] = useState("");
  const [verificationMessage, setVerificationMessage] = useState<string | null>(null);
  const requiresEmailVerification = verificationMessage !== null;
  const [oauthBusy, setOauthBusy] = useState(false);
  const [oauthProvider, setOauthProvider] = useState<Provider | null>(null);
  const [emailBusy, setEmailBusy] = useState(false);
  const [guestBusy, setGuestBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const turnstileSiteKey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY?.trim() ?? "";
  const turnstileEnabled =
    process.env.NEXT_PUBLIC_TURNSTILE_ENABLED === "1" ||
    process.env.NEXT_PUBLIC_TURNSTILE_ENABLED === "true";
  const needsTurnstileChallenge = turnstileEnabled && Boolean(turnstileSiteKey);
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [turnstileScriptReady, setTurnstileScriptReady] = useState(false);
  const [turnstileErrorMessage, setTurnstileErrorMessage] = useState<string | null>(null);
  const [turnstileRemountKey, setTurnstileRemountKey] = useState(0);
  const turnstileContainerRef = useRef<HTMLDivElement | null>(null);
  const turnstileWidgetIdRef = useRef<string | null>(null);
  const [showCreatorOnboardingNotice, setShowCreatorOnboardingNotice] = useState(false);
  const isCreatorLogin = audience === "creator";
  const isCreatorLoginDisabled = isCreatorLogin && !CREATOR_LOGIN_ENABLED;
  const todayIsoDate = useMemo(() => new Date().toISOString().slice(0, 10), []);

  useEffect(() => {
    if (getTurnstileApi()) setTurnstileScriptReady(true);
  }, []);

  useEffect(() => {
    if (!needsTurnstileChallenge || requiresEmailVerification) {
      setTurnstileToken(null);
      return;
    }
    if (!turnstileScriptReady || !turnstileContainerRef.current) return;

    const container = turnstileContainerRef.current;
    const api = getTurnstileApi();
    if (!api) return;

    container.innerHTML = "";
    const widgetId = api.render(container, {
      sitekey: turnstileSiteKey,
      theme: "light",
      callback: (token: string) => {
        setTurnstileErrorMessage(null);
        setTurnstileToken(token.trim() ? token.trim() : null);
      },
      "expired-callback": () => {
        setTurnstileToken(null);
        setTurnstileErrorMessage(
          "Security check expired. Please complete it again."
        );
      },
      "error-callback": () => {
        setTurnstileToken(null);
        setTurnstileErrorMessage(
          "Security check failed to load. Retry the check, then try again."
        );
      },
      "timeout-callback": () => {
        setTurnstileToken(null);
        setTurnstileErrorMessage(
          "Security check timed out. Retry the check, then try again."
        );
      },
    });
    turnstileWidgetIdRef.current = widgetId;

    return () => {
      const id = turnstileWidgetIdRef.current;
      turnstileWidgetIdRef.current = null;
      setTurnstileToken(null);
      if (id) {
        try {
          api.remove(id);
        } catch {
          /* ignore */
        }
      }
      container.innerHTML = "";
    };
  }, [
    needsTurnstileChallenge,
    requiresEmailVerification,
    turnstileScriptReady,
    turnstileSiteKey,
    turnstileRemountKey,
  ]);

  function resetTurnstileWidget() {
    const id = turnstileWidgetIdRef.current;
    const api = getTurnstileApi();
    if (id && api) {
      try {
        api.reset(id);
      } catch {
        /* ignore */
      }
    }
    setTurnstileToken(null);
    setTurnstileErrorMessage(null);
  }

  function showVerificationPanel(nextMessage: string) {
    setVerificationMessage(nextMessage);
    setPassword("");
    setShowPassword(false);
  }

  function retryTurnstileChallenge() {
    setTurnstileErrorMessage(null);
    setTurnstileToken(null);
    setTurnstileRemountKey((value) => value + 1);
  }

  async function signInWithOAuth(provider: Provider) {
    setMessage(null);
    setOauthBusy(true);
    setOauthProvider(provider);
    const result = await signInWithOAuthRedirect({
      provider,
      authRedirectBaseFromServer,
      nextPath,
      createSupabaseClient: createClient,
    });
    if (!result.ok) {
      setMessage(result.errorMessage ?? "Sign-in failed");
      setOauthBusy(false);
      setOauthProvider(null);
    }
  }

  async function submitEmailPassword(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage(null);

    if (password.trim().length < 8) {
      setMessage("Use at least 8 characters for your password.");
      return;
    }

    if (!isCreatorLogin && emailMode === "sign_up") {
      const parsedBirthDate = Date.parse(birthDate);
      if (Number.isNaN(parsedBirthDate)) {
        setMessage("Birthdate must be a valid date.");
        return;
      }
      const ageMs = Date.now() - parsedBirthDate;
      if (ageMs <= 0) {
        setMessage("Birthdate cannot result in a negative age.");
        return;
      }
    }

    const formData = new FormData(event.currentTarget);
    const formTurnstileToken =
      (formData.get("cf-turnstile-response") as string | null)?.trim() ?? "";
    const resolvedTurnstileToken =
      turnstileToken?.trim() || formTurnstileToken || "";
    if (needsTurnstileChallenge && !resolvedTurnstileToken) {
      setMessage("Please complete the security verification below.");
      return;
    }

    setEmailBusy(true);
    try {
      const base = resolveAuthRedirectBase(authRedirectBaseFromServer);
      if (!base) {
        setMessage(getRedirectBaseErrorMessage());
        return;
      }

      const redirectTo = `${base}/auth/callback?next=${encodeURIComponent(nextPath)}`;
      const payload: EmailPasswordAuthRequest = {
        email: email.trim(),
        password,
        mode: isCreatorLogin ? "sign_in" : emailMode,
        audience,
        birthDate,
        redirectTo,
        turnstileToken: resolvedTurnstileToken,
      };
      const result = await submitEmailPasswordAuth({ payload });
      if (!result.ok && result.requiresEmailVerification) {
        showVerificationPanel(emailNotActivatedMessage);
        return;
      }
      if (!result.ok) {
        setMessage(result.errorMessage ?? "Could not continue with email/password.");
        resetTurnstileWidget();
        return;
      }
      if (payload.mode === "sign_up") {
        if (result.requiresEmailVerification) {
          showVerificationPanel(emailVerificationMessage);
          return;
        }
        setEmailMode("sign_in");
        setPassword("");
        setShowPassword(false);
        setMessage(accountReadyMessage);
        resetTurnstileWidget();
        return;
      }
      window.location.assign(nextPath);
    } finally {
      setEmailBusy(false);
    }
  }

  function handleGuestFormSubmit(event: React.FormEvent<HTMLFormElement>) {
    setMessage(null);
    if (needsTurnstileChallenge && !turnstileToken) {
      event.preventDefault();
      setMessage("Please complete the security verification below.");
      return;
    }
    setGuestBusy(true);
  }

  if (isCreatorLoginDisabled) return <CreatorLoginDisabledScreen />;

  return (
    <>
      <LoginShell isCreatorLogin={isCreatorLogin}>
        <LoginAlerts
          initialSessionExpired={initialSessionExpired}
          initialOauthBrowserError={initialOauthBrowserError}
          authError={authError}
        />

        <LoginLegalNotice />

        <OAuthButtons
          isCreatorLogin={isCreatorLogin}
          oauthBusy={oauthBusy}
          oauthProvider={oauthProvider}
          onSignInWithOAuth={(provider) => {
            void signInWithOAuth(provider);
          }}
        />

        <EmailModeDivider isCreatorLogin={isCreatorLogin} />

        {verificationMessage !== null ? (
          <EmailVerificationPanel
            message={verificationMessage}
            email={email.trim()}
            onBackToSignIn={() => {
              setVerificationMessage(null);
              setEmailMode("sign_in");
              setMessage(null);
            }}
          />
        ) : (
          <EmailPasswordForm
            isCreatorLogin={isCreatorLogin}
            emailMode={emailMode}
            email={email}
            password={password}
            birthDate={birthDate}
            maxBirthDate={todayIsoDate}
            showPassword={showPassword}
            emailBusy={emailBusy}
            needsTurnstileChallenge={needsTurnstileChallenge}
            turnstileToken={turnstileToken}
            turnstileContainerRef={turnstileContainerRef}
            cspNonce={cspNonce}
            turnstileErrorMessage={turnstileErrorMessage}
            onSubmit={submitEmailPassword}
            onTurnstileScriptLoad={() => setTurnstileScriptReady(true)}
            onRetryTurnstile={retryTurnstileChallenge}
            onEmailModeChange={setEmailMode}
            onEmailChange={setEmail}
            onPasswordChange={setPassword}
            onBirthDateChange={setBirthDate}
            onToggleShowPassword={() => setShowPassword((value) => !value)}
          />
        )}

        {message ? (
          <p
            role="status"
            aria-live="polite"
            style={{
              ...loginWarningTextStyle,
              margin: "1rem 0 0",
            }}
          >
            {message}
          </p>
        ) : null}

        <form
          method="POST"
          action="/api/auth/guest-access"
          onSubmit={handleGuestFormSubmit}
          style={{ margin: 0 }}
        >
          <input type="hidden" name="turnstileToken" value={turnstileToken ?? ""} readOnly />
          <GuestAccessSection
            isCreatorLogin={isCreatorLogin}
            needsTurnstileChallenge={needsTurnstileChallenge}
            turnstileToken={turnstileToken}
            guestBusy={guestBusy}
            loginTextMuted={LOGIN_TEXT_MUTED}
          />
        </form>

        <CreatorAccessSection
          isCreatorLogin={isCreatorLogin}
          loginTextMuted={LOGIN_TEXT_MUTED}
          onOpenNotice={() => setShowCreatorOnboardingNotice(true)}
        />

        <LoginFooterLinks />
      </LoginShell>

      <CreatorOnboardingNoticeDialog
        isOpen={showCreatorOnboardingNotice}
        onClose={() => setShowCreatorOnboardingNotice(false)}
      />
    </>
  );
}
