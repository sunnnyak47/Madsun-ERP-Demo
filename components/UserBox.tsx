"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useStore } from "@/lib/store";
import { ROLE_LABEL } from "@/lib/types";

/** Header user box: who is logged in, their role, logout. No role switcher. */
export default function UserBox() {
  const { user, mode } = useStore();
  const router = useRouter();
  if (!user) return null;

  const logout = async () => {
    await fetch("/api/auth/logout", { method: "POST" }).catch(() => undefined);
    router.push("/login");
    router.refresh();
  };

  return (
    <div className="role-box">
      <div className="user-chip">
        <strong>{user.displayName}</strong>
        <span>{ROLE_LABEL[user.role]} · @{user.username}</span>
      </div>
      <span
        className={mode === "database" ? "db-badge db-live" : "db-badge db-demo"}
        title={mode === "database" ? "Data is saved in the live PostgreSQL database" : "Loading…"}
      >
        {mode === "database" ? "● Live database" : "○ Loading"}
      </span>
      <Link href="/change-password" className="btn btn-ghost btn-sm">Change password</Link>
      <button className="btn btn-ghost btn-sm" onClick={logout}>Logout</button>
    </div>
  );
}
