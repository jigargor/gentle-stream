import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { LoginForm } from "@/components/auth/LoginForm";

const createClientMock = vi.fn();
vi.mock("next/image", () => ({
  default: (props: React.ImgHTMLAttributes<HTMLImageElement>) =>
    React.createElement("img", { ...props, alt: props.alt ?? "" }),
}));
vi.mock("next/script", () => ({
  default: (props: Record<string, unknown>) => {
    const { children, ...rest } = props;
    return (
      <script data-testid="next-script" {...rest}>
        {children as React.ReactNode}
      </script>
    );
  },
}));
vi.mock("@/lib/supabase/client", () => ({
  createClient: () => createClientMock(),
}));

function stubLocation() {
  const assignMock = vi.fn();
  vi.stubGlobal(
    "location",
    { origin: "http://127.0.0.1:3000", assign: assignMock } as unknown as Location
  );
  return assignMock;
}

function fillCredentials() {
  fireEvent.change(screen.getByLabelText("Email"), {
    target: { value: "reader@example.com" },
  });
  fireEvent.change(screen.getByLabelText("Password"), {
    target: { value: "password123" },
  });
}

function submitFormFor(buttonName: string) {
  const form = screen.getByRole("button", { name: buttonName }).closest("form");
  if (!form) throw new Error(`Expected form for ${buttonName}`);
  fireEvent.submit(form);
}

function submitSignIn() {
  fillCredentials();
  submitFormFor("Sign in with email");
}

function submitSignUp() {
  fireEvent.click(screen.getByRole("button", { name: "Sign up" }));
  fillCredentials();
  fireEvent.change(screen.getByLabelText("Birthdate"), {
    target: { value: "1990-01-01" },
  });
  submitFormFor("Create account");
}

describe("LoginForm", () => {
  beforeEach(() => {
    createClientMock.mockReset();
    vi.stubGlobal("fetch", vi.fn());
    delete process.env.NEXT_PUBLIC_TURNSTILE_ENABLED;
    delete process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
  });

  it("shows password length error before calling the API", async () => {
    const fetchMock = vi.mocked(fetch);
    render(<LoginForm />);

    fireEvent.change(screen.getByLabelText("Email"), {
      target: { value: "reader@example.com" },
    });
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "short" },
    });
    const submitButton = screen.getByRole("button", {
      name: "Sign in with email",
    });
    const form = submitButton.closest("form");
    if (!form) throw new Error("Expected email sign-in form to exist");
    fireEvent.submit(form);

    expect(
      await screen.findByText("Use at least 8 characters for your password.")
    ).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("submits email sign-in and redirects", async () => {
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ requiresEmailVerification: false }), { status: 200 })
    );
    const assignMock = vi.fn();
    vi.stubGlobal(
      "location",
      { origin: "http://127.0.0.1:3000", assign: assignMock } as unknown as Location
    );

    render(<LoginForm authRedirectBaseFromServer="http://127.0.0.1:3000" />);

    fireEvent.change(screen.getByLabelText("Email"), {
      target: { value: "reader@example.com" },
    });
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "password123" },
    });
    const submitButton = screen.getByRole("button", { name: "Sign in with email" });
    const form = submitButton.closest("form");
    if (!form) throw new Error("Expected email sign-in form to exist");
    fireEvent.submit(form);

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/auth/email-password",
        expect.objectContaining({
          method: "POST",
        })
      );
    });

    await waitFor(() => {
      expect(assignMock).toHaveBeenCalledWith("/");
    });
  });

  it("toggles password visibility from hidden to visible", () => {
    render(<LoginForm />);
    const passwordInput = screen.getByLabelText("Password") as HTMLInputElement;
    expect(passwordInput.type).toBe("password");
    fireEvent.click(screen.getByRole("button", { name: "Show password" }));
    expect(passwordInput.type).toBe("text");
    fireEvent.click(screen.getByRole("button", { name: "Hide password" }));
    expect(passwordInput.type).toBe("password");
  });

  it("asks the user to activate their email after sign-up", async () => {
    vi.mocked(fetch).mockResolvedValue(
      new Response(JSON.stringify({ ok: true, requiresEmailVerification: true }), { status: 200 })
    );
    const assignMock = stubLocation();

    render(<LoginForm authRedirectBaseFromServer="http://127.0.0.1:3000" />);
    submitSignUp();

    const status = await screen.findByRole("status");
    expect(status).toHaveTextContent(/Open the activation link before signing in/);
    expect(status).toHaveTextContent("reader@example.com");
    expect(screen.queryByText(/sign in now/i)).not.toBeInTheDocument();
    expect(assignMock).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Back to sign in" }));
    expect(screen.getByRole("button", { name: "Sign in with email" })).toBeInTheDocument();
    expect(screen.getByLabelText("Email")).toHaveValue("reader@example.com");
    expect(screen.getByLabelText("Password")).toHaveValue("");
  });

  it("returns to sign-in when the project auto-confirms the account", async () => {
    vi.mocked(fetch).mockResolvedValue(
      new Response(JSON.stringify({ ok: true, requiresEmailVerification: false }), { status: 200 })
    );
    const assignMock = stubLocation();

    render(<LoginForm authRedirectBaseFromServer="http://127.0.0.1:3000" />);
    submitSignUp();

    expect(
      await screen.findByText("Account created. Sign in with your email and password.")
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Sign in with email" })).toBeInTheDocument();
    expect(assignMock).not.toHaveBeenCalled();
  });

  it("explains that the email is not activated when signing in too early", async () => {
    vi.mocked(fetch).mockResolvedValue(
      new Response(
        JSON.stringify({ error: "not activated", code: "ERR_EMAIL_NOT_CONFIRMED" }),
        { status: 403 }
      )
    );
    const assignMock = stubLocation();

    render(<LoginForm authRedirectBaseFromServer="http://127.0.0.1:3000" />);
    submitSignIn();

    expect(await screen.findByRole("status")).toHaveTextContent(
      "Your email hasn’t been activated yet."
    );
    expect(screen.queryByText("Invalid email or password.")).not.toBeInTheDocument();
    expect(assignMock).not.toHaveBeenCalled();
  });

  it("shows the generic error for a wrong password", async () => {
    vi.mocked(fetch).mockResolvedValue(
      new Response(
        JSON.stringify({ error: "Invalid email or password.", code: "ERR_INVALID_REQUEST" }),
        { status: 400 }
      )
    );
    const assignMock = stubLocation();

    render(<LoginForm authRedirectBaseFromServer="http://127.0.0.1:3000" />);
    submitSignIn();

    expect(await screen.findByText("Invalid email or password.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Sign in with email" })).toBeInTheDocument();
    expect(assignMock).not.toHaveBeenCalled();
  });

  it("blocks sign-up when birthdate would produce negative age", async () => {
    const fetchMock = vi.mocked(fetch);
    render(<LoginForm authRedirectBaseFromServer="http://127.0.0.1:3000" />);

    fireEvent.click(screen.getByRole("button", { name: "Sign up" }));
    fireEvent.change(screen.getByLabelText("Email"), {
      target: { value: "reader@example.com" },
    });
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "password123" },
    });
    const futureBirthDate = new Date(Date.now() + 24 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 10);
    fireEvent.change(screen.getByLabelText("Birthdate"), {
      target: { value: futureBirthDate },
    });

    const submitButton = screen.getByRole("button", { name: "Create account" });
    const form = submitButton.closest("form");
    if (!form) throw new Error("Expected sign-up form to exist");
    fireEvent.submit(form);

    expect(
      await screen.findByText("Birthdate cannot result in a negative age.")
    ).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("shows creator-disabled screen when creator login is not enabled", () => {
    render(<LoginForm audience="creator" />);

    expect(screen.getByText("Creator login")).toBeInTheDocument();
    expect(screen.getByText(/temporarily disabled pending approval/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Continue with Google" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Continue as guest" })).not.toBeInTheDocument();
  });

  it("disables guest browsing until turnstile challenge is solved", () => {
    process.env.NEXT_PUBLIC_TURNSTILE_ENABLED = "1";
    process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY = "turnstile-test-key";

    render(<LoginForm />);

    const guestButton = screen.getByRole("button", {
      name: "Continue as guest is disabled until security check is complete",
    });
    expect(guestButton).toBeDisabled();
    expect(
      screen.getByText("Complete the security check above to unlock guest browsing.")
    ).toBeInTheDocument();
    expect(
      screen.getByText("Complete the security check below before signing in.")
    ).toBeInTheDocument();
  });

  it("submits guest-access form on Continue as guest", () => {
    render(<LoginForm />);

    const button = screen.getByRole("button", { name: "Continue as guest" });
    expect(button).toHaveAttribute("type", "submit");

    const form = button.closest("form");
    expect(form).not.toBeNull();
    expect(form).toHaveAttribute("action", "/api/auth/guest-access");
    expect(form?.querySelector('input[name="turnstileToken"]')).not.toBeNull();
  });
});
