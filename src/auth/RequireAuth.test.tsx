import { act, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import type { Session } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";

type Listener = (event: string, session: Session | null) => void;
let listener: Listener = () => {};
vi.mock("../lib/supabase", () => ({
  supabase: {
    auth: {
      onAuthStateChange: (cb: Listener) => {
        listener = cb;
        return { data: { subscription: { unsubscribe: () => {} } } };
      },
    },
  },
}));

import { loadPrefs, savePrefs } from "../lib/prefs";
import { RequireAuth } from "./RequireAuth";
import { SessionProvider } from "./SessionProvider";

const fakeSession = { user: { id: "u1" } } as unknown as Session;

function Where() {
  const loc = useLocation();
  return <p>at {loc.pathname}{loc.search}</p>;
}

function mount(entry: string) {
  render(
    <SessionProvider>
      <MemoryRouter initialEntries={[entry]}>
        <Routes>
          <Route path="/sign-in" element={<Where />} />
          <Route path="/teams" element={<RequireAuth><p>Secret</p></RequireAuth>} />
        </Routes>
      </MemoryRouter>
    </SessionProvider>,
  );
}

beforeEach(() => {
  listener = () => {};
  localStorage.clear();
  delete document.documentElement.dataset.theme;
});

describe("RequireAuth", () => {
  it("shows a loading state until the session is known", () => {
    mount("/teams");
    expect(screen.getByRole("status")).toBeInTheDocument();
    expect(screen.queryByText("Secret")).not.toBeInTheDocument();
  });

  it("renders children when signed in", () => {
    mount("/teams");
    act(() => listener("INITIAL_SESSION", fakeSession));
    expect(screen.getByText("Secret")).toBeInTheDocument();
  });

  it("redirects to sign-in when signed out", () => {
    mount("/teams");
    act(() => listener("INITIAL_SESSION", null));
    expect(screen.getByText("at /sign-in")).toBeInTheDocument();
  });

  it("redirects when the session ends while the app is open", () => {
    mount("/teams");
    act(() => listener("INITIAL_SESSION", fakeSession));
    expect(screen.getByText("Secret")).toBeInTheDocument();
    act(() => listener("SIGNED_OUT", null));
    expect(screen.getByText("at /sign-in")).toBeInTheDocument();
  });

  it("keeps only the invite parameter", () => {
    mount("/teams?invite=AB12CD34EF56&x=1");
    act(() => listener("INITIAL_SESSION", null));
    expect(screen.getByText("at /sign-in?invite=AB12CD34EF56")).toBeInTheDocument();
  });

  it("applies the saved theme of the account as soon as the session is known, and resets it on sign-out", () => {
    savePrefs("u1", { ...loadPrefs("u1"), theme: "dark" });
    mount("/teams");
    expect(document.documentElement.dataset.theme).toBeUndefined();
    act(() => listener("INITIAL_SESSION", fakeSession));
    expect(document.documentElement.dataset.theme).toBe("dark");
    act(() => listener("SIGNED_OUT", null));
    expect(document.documentElement.dataset.theme).toBeUndefined();
    act(() => listener("SIGNED_IN", fakeSession));
    expect(document.documentElement.dataset.theme).toBe("dark");
  });
});
