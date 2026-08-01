import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "GOSHAWK Sim",
  description:
    "Learner-facing runtime for Project GOSHAWK — outbreak-readiness rehearsal for interdepartmental communications. Training only.",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body>
        <div className="min-h-screen">
          <header className="border-b border-slate-200 bg-white">
            <div className="mx-auto flex max-w-5xl items-center justify-between px-6 py-4">
              <div>
                <span className="font-mono text-sm font-semibold tracking-tight text-slate-900">
                  goshawk-sim
                </span>
                <span className="ml-3 text-xs text-slate-500">
                  Crisis Planning &amp; Operations · Sengkang General Hospital
                </span>
              </div>
              <span className="rounded bg-amber-100 px-2 py-1 text-[11px] font-medium text-amber-800">
                Training only · no diagnostic or treatment claim
              </span>
            </div>
          </header>
          <main className="mx-auto max-w-5xl px-6 py-8">{children}</main>
          <footer className="mx-auto max-w-5xl px-6 py-8 text-xs text-slate-400">
            Synthetic content only. No learner identity is collected. Local
            SQLite only — this scenario must not leave the SKH network.
          </footer>
        </div>
      </body>
    </html>
  );
}
