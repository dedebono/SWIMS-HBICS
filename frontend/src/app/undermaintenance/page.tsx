import type { Metadata } from "next";
import Link from "next/link";
import { Wrench } from "lucide-react";

export const metadata: Metadata = {
  title: "Sedang dalam Pemeliharaan — SWIMS",
  description:
    "SWIMS sedang dalam pemeliharaan. Kami akan kembali secepatnya. Terima kasih atas pengertian Anda.",
};

export default function UnderMaintenancePage() {
  return (
    <main className="relative flex min-h-screen flex-col items-center justify-center overflow-hidden bg-gradient-to-br from-slate-50 via-blue-50/60 to-slate-100 px-6 py-16">
      {/* Decorative background accents */}
      <div
        aria-hidden
        className="pointer-events-none absolute -top-24 -left-24 h-72 w-72 rounded-full bg-blue-200/40 blur-3xl"
      />
      <div
        aria-hidden
        className="pointer-events-none absolute -bottom-24 -right-24 h-72 w-72 rounded-full bg-indigo-200/40 blur-3xl"
      />

      <div className="relative z-10 flex w-full max-w-lg flex-col items-center text-center">
        <div className="flex h-20 w-20 items-center justify-center rounded-2xl bg-blue-600 shadow-lg shadow-blue-600/25">
          <Wrench className="h-10 w-10 text-white" aria-hidden />
        </div>

        <h1 className="mt-8 font-heading text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">
          Sedang dalam Pemeliharaan
        </h1>

        <p className="mt-4 text-base leading-relaxed text-slate-600 sm:text-lg">
          Website SWIMS sedang menjalani pemeliharaan untuk meningkatkan
          kualitas layanan. Kami akan kembali secepatnya.
        </p>

        <div className="mt-6 flex items-center gap-2 rounded-full border border-amber-200 bg-amber-50 px-4 py-2 text-sm font-medium text-amber-800">
          <span className="relative flex h-2.5 w-2.5">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-amber-400 opacity-75" />
            <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-amber-500" />
          </span>
          Pemeliharaan sedang berlangsung
        </div>

        <p className="mt-8 text-sm text-slate-500">
          Terima kasih atas pengertian dan kesabaran Anda.
        </p>

        <Link
          href="/"
          className="mt-8 inline-flex items-center rounded-lg bg-blue-600 px-6 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-blue-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
        >
          Kembali ke Halaman Utama
        </Link>
      </div>

      <p className="relative z-10 mt-16 text-xs text-slate-400">
        SWIMS — Sistem Kesejahteraan &amp; Manajemen Insiden
      </p>
    </main>
  );
}
