import Link from "next/link";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import ReportReview from "@/components/ReportReview";
import type { AdminReport } from "@/lib/adminReport";

async function loadReport(id: string) {
  const cookieStore = await cookies();
  const apiUrl = process.env.API_URL || "http://127.0.0.1:4000";
  const response = await fetch(`${apiUrl}/admin/reports/${encodeURIComponent(id)}`, {
    headers: { Cookie: cookieStore.toString() },
    cache: "no-store",
  });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error("Unable to load this report.");
  const body = await response.json() as { report: AdminReport };
  return body.report;
}

export default async function ReportPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const report = await loadReport(id);
  if (!report) notFound();
  return (
    <main className="min-h-screen bg-[#f8f8f2] px-5 py-10 text-[#304432]">
      <div className="mx-auto max-w-3xl">
        <Link href="/admin/reports" className="text-sm text-[#627d55] hover:underline">
          ← All reports
        </Link>
        <header className="my-10">
          <p className="mb-3 text-xs uppercase tracking-[0.2em] text-[#849575]">Misconduct report</p>
          <h1 className="font-serif text-4xl md:text-5xl">{report.subject.display_name}</h1>
          <p className="mt-4 text-sm text-[#71816c]">Reported by {report.reporter.display_name}</p>
        </header>
        <ReportReview report={report} />
      </div>
    </main>
  );
}
