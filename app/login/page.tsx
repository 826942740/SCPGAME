"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";

type ApiError = { error?: { message?: string } };

export default function LoginPage() {
  const router = useRouter();
  const [username, setUsername] = useState("demo");
  const [password, setPassword] = useState("demo123");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);

    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password }),
      });
      const json = (await res.json()) as ApiError;
      if (!res.ok) {
        setError(json.error?.message || "身份验证失败");
        return;
      }
      router.push("/console");
    } catch {
      setError("网络连接异常");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="login-wrapper">
      <div className="login-card">
        <div className="login-header">
          <h1>身份验证</h1>
          <p>SECURITY CLEARANCE VERIFICATION</p>
        </div>

        <div className="card-glow">
          <form onSubmit={onSubmit} className="grid" style={{ gap: 14 }}>
            <div className="form-group">
              <label className="form-label">特工编号</label>
              <input
                className="input"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                autoComplete="username"
              />
            </div>
            <div className="form-group">
              <label className="form-label">访问密钥</label>
              <input
                className="input"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="current-password"
              />
            </div>
            <button className="btn-primary" disabled={loading}>
              {loading ? "验证中..." : "验证身份"}
            </button>

            {error && <div className="error-banner">{error}</div>}

            <p className="muted" style={{ textAlign: "center" }}>
              测试账号：demo / demo123
            </p>
          </form>
        </div>
      </div>
    </div>
  );
}
