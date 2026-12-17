"use client";

import { FormEvent, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { MotionPage } from "@/components/Motion";
import { ThemeSwitcher } from "@/components/ThemeProvider";
import { TopBar } from "@/components/TopBar";
import { readCameraBackground, type CameraBackground } from "@/components/table/cameraBackground";
import { ApiError, api } from "@/lib/api";
import {
  CALL_CAMERA_BG_KEY,
  CALL_MIRROR_KEY,
  CALL_MUSIC_VOLUME_KEY,
  CALL_QUALITY_KEY,
  readCallQuality,
  readMusicVolume,
  type CallQuality,
} from "@/lib/call-prefs";
import type { MeUser } from "@/lib/types";

export default function AccountPage() {
  const router = useRouter();
  const [me, setMe] = useState<MeUser | null>(null);
  const [name, setName] = useState("");
  const [nameError, setNameError] = useState("");
  const [nameNote, setNameNote] = useState("");
  const [savingName, setSavingName] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordError, setPasswordError] = useState("");
  const [passwordNote, setPasswordNote] = useState("");
  const [savingPassword, setSavingPassword] = useState(false);
  const [quality, setQuality] = useState<CallQuality>("balanced");
  const [mirror, setMirror] = useState(true);
  const [cameraBg, setCameraBg] = useState<CameraBackground>("room");
  const [musicVolume, setMusicVolume] = useState(0.7);
  const [signOutError, setSignOutError] = useState("");

  useEffect(() => {
    api<{ user: MeUser }>("/api/me")
      .then((data) => {
        setMe(data.user);
        setName(data.user.displayName);
      })
      .catch((err: unknown) => {
        if (err instanceof ApiError && err.status === 401) router.replace("/");
        else console.error("Could not load account", err);
      });
  }, [router]);

  useEffect(() => {
    setQuality(readCallQuality(localStorage.getItem(CALL_QUALITY_KEY)));
    setMirror(localStorage.getItem(CALL_MIRROR_KEY) !== "0");
    setCameraBg(readCameraBackground(localStorage.getItem(CALL_CAMERA_BG_KEY)));
    setMusicVolume(readMusicVolume(localStorage.getItem(CALL_MUSIC_VOLUME_KEY)));
  }, []);

  async function saveName(event: FormEvent) {
    event.preventDefault();
    if (!me) return;
    const next = name.trim();
    setNameError("");
    setNameNote("");
    if (!next) {
      setNameError("Choose a display name.");
      return;
    }
    if (next === me.displayName) return;
    setSavingName(true);
    try {
      const data = await api<{ user: MeUser }>("/api/me", {
        method: "PATCH",
        body: JSON.stringify({ displayName: next }),
      });
      setMe(data.user);
      setName(data.user.displayName);
      setNameNote("Name updated.");
    } catch (err: unknown) {
      if (err instanceof ApiError) setNameError(err.message);
      else {
        console.error("Could not update display name", err);
        setNameError("Could not update your name.");
      }
    } finally {
      setSavingName(false);
    }
  }

  async function savePassword(event: FormEvent) {
    event.preventDefault();
    setPasswordError("");
    setPasswordNote("");
    if (newPassword.length < 6) {
      setPasswordError("Password must be at least 6 characters.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError("Those new passwords don't match.");
      return;
    }
    setSavingPassword(true);
    try {
      await api("/api/me/password", {
        method: "POST",
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setPasswordNote("Password updated. Other browsers will need to sign in again.");
    } catch (err: unknown) {
      if (err instanceof ApiError) setPasswordError(err.message);
      else {
        console.error("Could not update password", err);
        setPasswordError("Could not update your password.");
      }
    } finally {
      setSavingPassword(false);
    }
  }

  async function logout() {
    setSignOutError("");
    try {
      await api("/api/logout", { method: "POST" });
      router.push("/");
    } catch (err: unknown) {
      console.error("Could not sign out", err);
      setSignOutError(err instanceof ApiError ? err.message : "Could not sign out.");
    }
  }

  function chooseQuality(next: CallQuality) {
    setQuality(next);
    localStorage.setItem(CALL_QUALITY_KEY, next);
  }

  function chooseBackground(next: CameraBackground) {
    setCameraBg(next);
    localStorage.setItem(CALL_CAMERA_BG_KEY, next);
  }

  function chooseMirror(next: boolean) {
    setMirror(next);
    localStorage.setItem(CALL_MIRROR_KEY, next ? "1" : "0");
  }

  function chooseMusicVolume(next: number) {
    const value = Math.min(1, Math.max(0, next));
    setMusicVolume(value);
    localStorage.setItem(CALL_MUSIC_VOLUME_KEY, String(value));
  }

  return (
    <MotionPage>
      <TopBar name={me?.displayName} isSiteAdmin={me?.isSiteAdmin} backHref="/vault/" backLabel="My Vault" />
      <main className="mx-auto max-w-[640px] px-6 pb-16">
        <h1 className="display-name mb-8 mt-8 text-4xl">Account</h1>
        {!me ? (
          <p className="text-sm text-[var(--ink-dim)]">Loading…</p>
        ) : (
          <>
            <section className="surface mb-4 p-4">
              <h2 className="text-sm font-semibold">Name</h2>
              <p className="mt-1 text-sm text-[var(--ink-dim)]">Players see this name. It is also what you type to sign in.</p>
              <form className="mt-4" onSubmit={(event) => void saveName(event)}>
                <label className="mb-1 block text-[0.68rem] uppercase tracking-[0.05em] text-[var(--ink-dim)]" htmlFor="display-name">
                  Display name
                </label>
                <input
                  id="display-name"
                  className="field-input"
                  value={name}
                  maxLength={40}
                  autoComplete="username"
                  spellCheck={false}
                  onChange={(event) => {
                    setName(event.target.value);
                    setNameNote("");
                    setNameError("");
                  }}
                />
                <div className="mt-3 flex flex-wrap items-center gap-3">
                  <button className="btn btn-primary" type="submit" disabled={savingName || name.trim() === me.displayName}>
                    Save name
                  </button>
                  {nameNote ? <span className="text-sm text-[var(--ok)]">{nameNote}</span> : null}
                </div>
                {nameError ? <p className="mt-2 text-sm text-[var(--danger)]">{nameError}</p> : null}
              </form>
            </section>

            <section className="surface mb-4 p-4">
              <h2 className="text-sm font-semibold">Password</h2>
              <p className="mt-1 text-sm text-[var(--ink-dim)]">At least 6 characters. Changing it signs out your other browsers.</p>
              <form className="mt-4 flex flex-col gap-3" onSubmit={(event) => void savePassword(event)}>
                <label>
                  <span className="mb-1 block text-[0.68rem] uppercase tracking-[0.05em] text-[var(--ink-dim)]">Current password</span>
                  <input
                    className="field-input"
                    type="password"
                    autoComplete="current-password"
                    value={currentPassword}
                    onChange={(event) => {
                      setCurrentPassword(event.target.value);
                      setPasswordNote("");
                      setPasswordError("");
                    }}
                  />
                </label>
                <label>
                  <span className="mb-1 block text-[0.68rem] uppercase tracking-[0.05em] text-[var(--ink-dim)]">New password</span>
                  <input
                    className="field-input"
                    type="password"
                    autoComplete="new-password"
                    value={newPassword}
                    onChange={(event) => {
                      setNewPassword(event.target.value);
                      setPasswordNote("");
                      setPasswordError("");
                    }}
                  />
                </label>
                <label>
                  <span className="mb-1 block text-[0.68rem] uppercase tracking-[0.05em] text-[var(--ink-dim)]">Confirm new password</span>
                  <input
                    className="field-input"
                    type="password"
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(event) => {
                      setConfirmPassword(event.target.value);
                      setPasswordNote("");
                      setPasswordError("");
                    }}
                  />
                </label>
                <div className="flex flex-wrap items-center gap-3">
                  <button className="btn btn-primary" type="submit" disabled={savingPassword || !currentPassword || !newPassword || !confirmPassword}>
                    Update password
                  </button>
                  {passwordNote ? <span className="text-sm text-[var(--ok)]">{passwordNote}</span> : null}
                </div>
                {passwordError ? <p className="text-sm text-[var(--danger)]">{passwordError}</p> : null}
              </form>
            </section>

            <section className="surface mb-4 p-4">
              <h2 className="text-sm font-semibold">This browser</h2>
              <p className="mt-1 text-sm text-[var(--ink-dim)]">
                Theme and call defaults stay on this browser. A call that is already open keeps its current settings until you change them there or join again.
                Microphone and camera stay in the call's Devices menu.
              </p>
              <div className="mt-4 flex flex-col gap-4">
                <label className="block text-sm">
                  Theme
                  <ThemeSwitcher className="mt-1 w-full" />
                </label>
                <label className="block text-sm">
                  Call quality
                  <select
                    className="theme-switch mt-1 w-full"
                    value={quality}
                    aria-label="Call quality"
                    onChange={(event) => chooseQuality(readCallQuality(event.target.value))}
                  >
                    <option value="low">Low</option>
                    <option value="balanced">Balanced</option>
                    <option value="high">High</option>
                  </select>
                </label>
                <label className="block text-sm">
                  Camera background
                  <select
                    className="theme-switch mt-1 w-full"
                    value={cameraBg}
                    aria-label="Camera background"
                    onChange={(event) => chooseBackground(readCameraBackground(event.target.value))}
                  >
                    <option value="room">Room</option>
                    <option value="blur">Blurred</option>
                    <option value="hide">Hidden</option>
                  </select>
                </label>
                <p className="text-sm text-[var(--ink-dim)]">Hidden and blurred are what the table sees. Low quality is for a poor connection.</p>
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={mirror} onChange={(event) => chooseMirror(event.target.checked)} />
                  Mirror my camera
                </label>
                <label className="block text-sm">
                  Music you hear
                  <input
                    className="mt-2 w-full"
                    type="range"
                    min={0}
                    max={100}
                    value={Math.round(musicVolume * 100)}
                    aria-label="Music volume"
                    onChange={(event) => chooseMusicVolume(Number(event.target.value) / 100)}
                  />
                </label>
              </div>
            </section>

            {me.isSiteAdmin ? (
              <p className="mb-4 text-sm">
                <Link href="/admin/" className="underline">
                  Site admin
                </Link>
              </p>
            ) : null}

            <button type="button" className="btn" onClick={() => void logout()}>
              Sign out
            </button>
            {signOutError ? <p className="mt-2 text-sm text-[var(--danger)]">{signOutError}</p> : null}
          </>
        )}
      </main>
    </MotionPage>
  );
}
