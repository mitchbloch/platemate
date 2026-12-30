// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AuthApiError, AuthRetryableFetchError } from "@supabase/supabase-js";

const auth = vi.hoisted(() => ({ resetPasswordForEmail: vi.fn(), verifyOtp: vi.fn(), updateUser: vi.fn(), signInWithPassword: vi.fn() }));
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({ auth }) }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(window.location.search),
}));

import LoginPage from "../../login/page";
import ResetPasswordPage from "../page";

const ok = { data: {}, error: null };
const offline = { data: {}, error: new AuthRetryableFetchError("Failed to fetch", 0) };
const refused = (message: string, status = 400) => ({ data: {}, error: new AuthApiError(message, status, undefined) });

beforeEach(() => {
  for (const mock of Object.values(auth)) mock.mockReset().mockResolvedValue(ok);
  window.history.replaceState(null, "", "/login");
});

describe("asking for a link", () => {
  async function ask() {
    render(<LoginPage />);
    await userEvent.type(screen.getByLabelText("Email"), "sam@example.com");
    await userEvent.click(screen.getByRole("button", { name: "Forgot password?" }));
    // The email already typed carries over
    expect(screen.getByLabelText("Email")).toHaveValue("sam@example.com");
    await userEvent.click(screen.getByRole("button", { name: "Email me a link" }));
  }

  it.each([
    ["it was sent", ok],
    ["the address can't be sent to", refused("Email address not authorized")],
    ["too many were asked for", refused("email rate limit exceeded", 429)],
    ["sending failed", refused("Error sending recovery email", 500)],
  ])("says the same when %s", async (_case, answer) => {
    auth.resetPasswordForEmail.mockResolvedValue(answer);
    await ask();
    expect(await screen.findByRole("status")).toHaveTextContent("If there’s an account for sam@example.com, a link to set a new password is on its way.");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(auth.resetPasswordForEmail).toHaveBeenCalledWith("sam@example.com");
  });

  it("says when it couldn't reach the server, and lets them retry", async () => {
    auth.resetPasswordForEmail.mockResolvedValueOnce(offline);
    await ask();
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't reach the server");
    await userEvent.click(screen.getByRole("button", { name: "Email me a link" }));
    expect(await screen.findByRole("status")).toBeInTheDocument();
  });

  it("opens straight from an expired link, and goes back to signing in", async () => {
    window.history.replaceState(null, "", "/login?forgot=1");
    render(<LoginPage />);
    await userEvent.click(screen.getByRole("button", { name: "Back to sign in" }));
    expect(screen.getByRole("button", { name: "Sign in" })).toBeInTheDocument();
  });
});

describe("setting the new password", () => {
  function open(hash = "#token_hash=pkce_abc123") {
    window.history.replaceState(null, "", `/reset-password${hash}`);
    render(<ResetPasswordPage />);
  }
  async function save(password: string, repeat = password) {
    for (const [label, value] of [[/New password/, password], ["Type it again", repeat]] as const) {
      await userEvent.clear(screen.getByLabelText(label));
      await userEvent.type(screen.getByLabelText(label), value);
    }
    await userEvent.click(screen.getByRole("button", { name: "Save password" }));
  }

  it("uses the link only on saving, so opening it doesn't spend it", async () => {
    open();
    expect(auth.verifyOtp).not.toHaveBeenCalled();
    await save("correct horse");
    expect(await screen.findByText("Your password is changed")).toBeInTheDocument();
    expect(auth.verifyOtp).toHaveBeenCalledExactlyOnceWith({ type: "recovery", token_hash: "pkce_abc123" });
    expect(auth.updateUser).toHaveBeenCalledExactlyOnceWith({ password: "correct horse" });
  });

  it.each([["short77", "short77", "at least 8 characters"], ["correct horse", "correct house", "don't match"]])(
    "checks %s / %s before using the link", async (password, repeat, message) => {
      open();
      await save(password, repeat);
      expect(screen.getByRole("alert")).toHaveTextContent(message);
      expect(auth.verifyOtp).not.toHaveBeenCalled();
    },
  );

  it("doesn't use the link again after Supabase refuses the password", async () => {
    auth.updateUser.mockResolvedValueOnce(refused("New password should be different from the old password."));
    open();
    await save("correct horse");
    expect(await screen.findByRole("alert")).toHaveTextContent("different from the old password");
    await save("battery staple");
    expect(await screen.findByText("Your password is changed")).toBeInTheDocument();
    expect(auth.verifyOtp).toHaveBeenCalledOnce();
  });

  it("keeps the link when the server can't be reached", async () => {
    auth.verifyOtp.mockResolvedValueOnce(offline);
    open();
    await save("correct horse");
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't reach the server");
    await userEvent.click(screen.getByRole("button", { name: "Save password" }));
    await waitFor(() => expect(auth.updateUser).toHaveBeenCalledOnce());
  });

  it("offers a new link when this one was used or expired", async () => {
    auth.verifyOtp.mockResolvedValue(refused("Email link is invalid or has expired", 403));
    open();
    await save("correct horse");
    expect(await screen.findByRole("link", { name: "Get a new link" })).toHaveAttribute("href", "/login?forgot=1");
    expect(auth.updateUser).not.toHaveBeenCalled();
  });

  it.each(["", "#", "#token_hash=", "#error=access_denied"])("offers a new link without a token (%s)", (hash) => {
    open(hash);
    expect(screen.getByRole("link", { name: "Get a new link" })).toBeInTheDocument();
  });
});
