import Link from "next/link";
import { cookies } from "next/headers";
import { ReportList } from "@/components/adminReports";
import type { AdminReport } from "@/lib/adminReport";

async function loadReports() {
  const cookieStore = await cookies();
  const apiUrl = process.env.API_URL || "http://127.0.0.1:4000";
  const response = await fetch(`${apiUrl}/admin/reports`, {
    headers: { Cookie: cookieStore.toString() },
    cache: "no-store",
  });
  if (!response.ok) throw new Error("Unable to load misconduct reports.");
  const body = await response.json() as { reports: AdminReport[] };
  return body.reports;
}

export default async function ReportsPage() {
  const reports = await loadReports();
  return (
    <main className="min-h-screen bg-[#f8f8f2] px-5 py-10 text-[#304432]">
      <div className="mx-auto max-w-6xl">
        <Link href="/admin" className="text-sm text-[#627d55] hover:underline">
          ← Back to Admin Dashboard
        </Link>
        <header className="my-10">
          <p className="mb-3 text-xs uppercase tracking-[0.2em] text-[#849575]">HolaThere Administration</p>
          <h1 className="font-serif text-4xl md:text-5xl">Misconduct reports</h1>
          <p className="mt-4 max-w-xl text-sm text-[#71816c]">
            Open a report to watch the retained clip, read the transcript, and see the other reports from that person.
          </p>
        </header>
        <ReportList reports={reports} />
      </div>
    </main>
  );
}
