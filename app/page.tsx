import Link from "next/link";

export default function HomePage() {
  return (
    <div className="landing">
      <div className="landing-logo">SCP 基金会</div>
      <div className="landing-classified">机密 · CLASSIFIED</div>

      <p className="landing-desc">
        特殊收容程序基金会<br />
        任务控制终端 v2.1<br />
        仅限授权特工访问
      </p>

      <div className="landing-divider" />

      <Link href="/login" style={{ width: "100%", maxWidth: 280 }}>
        <button className="btn-primary" style={{ width: "100%" }}>
          身份验证 · 进入系统
        </button>
      </Link>

      <p className="muted" style={{ marginTop: 24 }}>
        未经授权的访问将被追踪并处理
      </p>
    </div>
  );
}
