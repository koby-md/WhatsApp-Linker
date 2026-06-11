import { useState, useEffect, useRef } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const queryClient = new QueryClient();

type Status = "idle" | "loading" | "code_ready" | "connected" | "failed";

interface Session {
  sessionId: string;
  code: string;
}

function PairingApp() {
  const [phone, setPhone] = useState("");
  const [status, setStatus] = useState<Status>("idle");
  const [session, setSession] = useState<Session | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [creds, setCreds] = useState<unknown | null>(null);
  const eventSourceRef = useRef<EventSource | null>(null);

  const BASE = import.meta.env.BASE_URL.replace(/\/$/, "");

  useEffect(() => {
    return () => {
      eventSourceRef.current?.close();
    };
  }, []);

  const connectSSE = (sessionId: string) => {
    eventSourceRef.current?.close();
    const es = new EventSource(`${BASE}/api/pair/events/${sessionId}`);
    eventSourceRef.current = es;

    es.onmessage = (e: MessageEvent) => {
      try {
        const data = JSON.parse(e.data as string) as {
          type: string;
          status?: string;
          code?: string;
          error?: string;
        };
        if (data.type === "connected" || data.status === "connected") {
          setStatus("connected");
          es.close();
          fetchCreds(sessionId);
        } else if (data.type === "error" || data.status === "failed") {
          setStatus("failed");
          setError(data.error ?? "فشل الاتصال");
          es.close();
        }
      } catch {
        // ignore parse errors
      }
    };

    es.onerror = () => {
      // SSE can disconnect on connection open — that's normal
    };
  };

  const fetchCreds = async (sessionId: string) => {
    try {
      const res = await fetch(`${BASE}/api/pair/creds/${sessionId}`);
      if (res.ok) {
        const data = (await res.json()) as { creds: unknown };
        setCreds(data.creds);
      }
    } catch {
      // ignore
    }
  };

  const generate = async () => {
    const clean = phone.replace(/\D/g, "");
    if (!clean || clean.length < 7) {
      setError("أدخل رقم هاتف صحيح مع مفتاح الدولة");
      return;
    }

    setStatus("loading");
    setError(null);
    setSession(null);
    setCreds(null);

    try {
      const res = await fetch(`${BASE}/api/pair/generate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone: clean }),
      });
      const data = (await res.json()) as {
        sessionId?: string;
        code?: string;
        error?: string;
      };
      if (!res.ok || !data.sessionId || !data.code) {
        setError(data.error ?? "حدث خطأ");
        setStatus("failed");
        return;
      }
      setSession({ sessionId: data.sessionId, code: data.code });
      setStatus("code_ready");
      connectSSE(data.sessionId);
    } catch {
      setError("تعذر الاتصال بالخادم");
      setStatus("failed");
    }
  };

  const downloadCreds = () => {
    if (!creds) return;
    const blob = new Blob([JSON.stringify(creds, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "creds.json";
    a.click();
    URL.revokeObjectURL(url);
  };

  const reset = () => {
    eventSourceRef.current?.close();
    setStatus("idle");
    setSession(null);
    setError(null);
    setCreds(null);
    setPhone("");
  };

  const formatCode = (code: string) => {
    const clean = code.replace(/-/g, "");
    return clean.match(/.{1,4}/g)?.join("-") ?? code;
  };

  return (
    <div className="min-h-screen bg-background flex flex-col items-center justify-center p-4">
      {/* Background decoration */}
      <div className="fixed inset-0 overflow-hidden pointer-events-none">
        <div className="absolute -top-40 -right-40 w-96 h-96 rounded-full bg-primary/5 blur-3xl" />
        <div className="absolute -bottom-40 -left-40 w-96 h-96 rounded-full bg-primary/5 blur-3xl" />
      </div>

      <div className="relative w-full max-w-md">
        {/* Header */}
        <div className="text-center mb-8">
          <div className="inline-flex items-center justify-center w-16 h-16 rounded-full bg-primary/15 mb-4 pulse-ring">
            <WhatsAppIcon />
          </div>
          <h1 className="text-2xl font-bold text-foreground tracking-tight">
            ربط واتساب
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            بواسطة{" "}
            <span className="text-primary font-semibold">SM KOBY</span>
          </p>
        </div>

        {/* Card */}
        <div className="bg-card border border-border rounded-2xl p-6 shadow-2xl">
          {status === "idle" || status === "failed" ? (
            <IdleForm
              phone={phone}
              setPhone={setPhone}
              onGenerate={generate}
              error={error}
            />
          ) : status === "loading" ? (
            <LoadingState />
          ) : status === "code_ready" ? (
            <CodeReadyState
              code={formatCode(session?.code ?? "")}
              onReset={reset}
            />
          ) : status === "connected" ? (
            <ConnectedState
              onDownload={downloadCreds}
              hasCreds={!!creds}
              onReset={reset}
            />
          ) : null}
        </div>

        {/* Footer */}
        <p className="text-center text-xs text-muted-foreground mt-6">
          SM KOBY © {new Date().getFullYear()} — جميع الحقوق محفوظة
        </p>
      </div>
    </div>
  );
}

function IdleForm({
  phone,
  setPhone,
  onGenerate,
  error,
}: {
  phone: string;
  setPhone: (v: string) => void;
  onGenerate: () => void;
  error: string | null;
}) {
  return (
    <div className="space-y-4">
      <div>
        <label className="block text-sm font-medium text-foreground mb-2">
          رقم الهاتف
        </label>
        <div className="relative">
          <input
            type="tel"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="212697516526"
            className="w-full bg-secondary border border-border rounded-xl px-4 py-3 text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/60 text-left ltr transition"
            dir="ltr"
            onKeyDown={(e) => e.key === "Enter" && onGenerate()}
          />
        </div>
        <p className="text-xs text-muted-foreground mt-1.5">
          أدخل الرقم مع مفتاح الدولة بدون علامة +
        </p>
      </div>

      {error && (
        <div className="bg-destructive/15 border border-destructive/30 rounded-xl px-4 py-3 text-sm text-destructive">
          {error}
        </div>
      )}

      <button
        onClick={onGenerate}
        className="w-full bg-primary text-primary-foreground font-semibold rounded-xl py-3 transition hover:opacity-90 active:scale-[0.98]"
      >
        توليد كود الربط
      </button>
    </div>
  );
}

function LoadingState() {
  return (
    <div className="py-8 flex flex-col items-center gap-4">
      <div className="w-12 h-12 rounded-full border-2 border-primary/30 border-t-primary animate-spin" />
      <p className="text-sm text-muted-foreground text-center">
        جاري الاتصال بواتساب...
        <br />
        <span className="text-xs">قد يستغرق ذلك حتى 20 ثانية</span>
      </p>
    </div>
  );
}

function CodeReadyState({
  code,
  onReset,
}: {
  code: string;
  onReset: () => void;
}) {
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    await navigator.clipboard.writeText(code.replace(/-/g, ""));
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="space-y-5">
      <div className="text-center">
        <div className="w-10 h-10 rounded-full bg-primary/15 mx-auto flex items-center justify-center mb-3">
          <span className="text-primary text-lg">🔑</span>
        </div>
        <h2 className="text-base font-semibold text-foreground">كود الربط</h2>
        <p className="text-xs text-muted-foreground mt-1">
          افتح واتساب ← الأجهزة المرتبطة ← ربط جهاز ← ربط برمز
        </p>
      </div>

      {/* Code Display */}
      <button
        onClick={copy}
        className="code-reveal w-full bg-secondary border border-primary/30 rounded-2xl py-5 px-4 text-center cursor-pointer hover:border-primary/60 transition group"
      >
        <div
          className="text-3xl font-mono font-bold tracking-[0.25em] text-primary"
          dir="ltr"
        >
          {code}
        </div>
        <p className="text-xs text-muted-foreground mt-2 group-hover:text-primary transition">
          {copied ? "✓ تم النسخ" : "اضغط للنسخ"}
        </p>
      </button>

      {/* Waiting indicator */}
      <div className="flex items-center gap-2 text-sm text-muted-foreground justify-center">
        <span className="w-2 h-2 rounded-full bg-primary animate-pulse" />
        في انتظار الربط من واتساب...
      </div>

      <button
        onClick={onReset}
        className="w-full bg-secondary text-secondary-foreground text-sm rounded-xl py-2.5 hover:opacity-80 transition"
      >
        إلغاء والبدء من جديد
      </button>
    </div>
  );
}

function ConnectedState({
  onDownload,
  hasCreds,
  onReset,
}: {
  onDownload: () => void;
  hasCreds: boolean;
  onReset: () => void;
}) {
  return (
    <div className="space-y-5 py-2">
      <div className="text-center">
        <div className="w-14 h-14 rounded-full bg-primary/20 mx-auto flex items-center justify-center mb-3 animate-bounce-once">
          <span className="text-3xl">✅</span>
        </div>
        <h2 className="text-lg font-bold text-primary">تم الربط بنجاح!</h2>
        <p className="text-sm text-muted-foreground mt-1">
          تم ربط الجلسة بنجاح. يمكنك الآن تحميل ملف البيانات.
        </p>
      </div>

      <button
        onClick={onDownload}
        disabled={!hasCreds}
        className="w-full bg-primary text-primary-foreground font-semibold rounded-xl py-3 transition hover:opacity-90 active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
      >
        <DownloadIcon />
        تحميل creds.json
      </button>

      <button
        onClick={onReset}
        className="w-full bg-secondary text-secondary-foreground text-sm rounded-xl py-2.5 hover:opacity-80 transition"
      >
        ربط رقم آخر
      </button>
    </div>
  );
}

function WhatsAppIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      className="w-8 h-8 fill-primary"
      xmlns="http://www.w3.org/2000/svg"
    >
      <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413Z" />
    </svg>
  );
}

function DownloadIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      className="w-5 h-5"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4"
      />
    </svg>
  );
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <PairingApp />
    </QueryClientProvider>
  );
}
