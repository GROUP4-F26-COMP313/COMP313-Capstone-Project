
import Link from "next/link";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";

interface Certificate {
  id: string;
  username: string | null;
  display_name: string;
  email: string | null;
  language: string;
  exam: string;
  original_filename: string;
  status: "pending" | "approved" | "rejected";
  admin_cefr: string | null;
  rejection_reason?: string | null;
}

export default async function CertificateHistoryPage({
  params,
}: {
  params: Promise<{ status: string }>;
}) {
  const { status } = await params;

  if (status !== "approved" && status !== "rejected") {
    notFound();
  }

  const cookieStore = await cookies();
  const apiUrl =
    process.env.API_URL || "http://127.0.0.1:4000";

  const response = await fetch(`${apiUrl}/admin/certificates`, {
    headers: {
      Cookie: cookieStore.toString(),
    },
    cache: "no-store",
  });

  if (!response.ok) {
    throw new Error("Unable to load certificate history.");
  }

  const allCertificates =
    (await response.json()) as Certificate[];

  const certificates = allCertificates.filter(
    (certificate) => certificate.status === status
  );

  const approved = status === "approved";
  const title = approved
    ? "Approved Certificates"
    : "Rejected Certificates";

  return (
    <main className="min-h-screen bg-[#f8f8f2] px-5 py-10 text-[#304432]">
      <div className="mx-auto max-w-5xl">
        <Link
          href="/admin/certificates"
          className="text-sm text-[#627d55] hover:underline"
        >
          ← Back to Certificate Management
        </Link>

        <header className="my-10">
          <p className="mb-3 text-xs uppercase tracking-[0.2em] text-[#849575]">
            HolaThere Administration
          </p>

          <h1 className="font-serif text-4xl md:text-5xl">
            {title}
          </h1>

          <p className="mt-4 text-sm text-[#71816c]">
            Previously reviewed certificate submissions.
          </p>
        </header>

        <section className="space-y-4">
          <p className="text-sm text-[#71816c]">
            {certificates.length} {status} submission(s)
          </p>

          {certificates.length === 0 ? (
            <div className="rounded-2xl border border-[#dde5d5] bg-white p-12 text-center text-[#71816c]">
              No {status} certificates yet.
            </div>
          ) : (
            certificates.map((certificate) => (
              <article
                key={certificate.id}
                className="rounded-2xl border border-[#dde5d5] bg-white p-6"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="text-xs font-medium uppercase tracking-wider text-[#849575]">
                      {certificate.language} ·{" "}
                      {certificate.exam.replaceAll("_", " ")}
                    </p>

                    <h2 className="mt-2 font-serif text-xl">
                      {certificate.username ||
                        certificate.display_name}
                    </h2>

                    <p className="mt-1 text-sm text-[#71816c]">
                      {certificate.email || "No email available"}
                    </p>
                  </div>

                  <span
                    className={`rounded-full px-4 py-1.5 text-xs font-medium ${
                      approved
                        ? "bg-[#e7f0e2] text-[#526e48]"
                        : "bg-[#faeae7] text-[#9a4a3d]"
                    }`}
                  >
                    {approved ? "Approved" : "Rejected"}
                  </span>
                </div>

                <div className="mt-5 grid gap-4 border-t border-[#edf0e8] pt-5 sm:grid-cols-2">
                  <div>
                    <p className="text-xs text-[#71816c]">
                      Submitted filename
                    </p>
                    <p className="mt-1 break-all text-sm">
                      {certificate.original_filename}
                    </p>
                  </div>

                  <div>
                    <p className="text-xs text-[#71816c]">
                      {approved
                        ? "Approved CEFR level"
                        : "Rejection reason"}
                    </p>
                    <p className="mt-1 whitespace-pre-wrap text-sm">
                      {approved
                        ? certificate.admin_cefr || "Not recorded"
                        : certificate.rejection_reason ||
                          "No reason provided"}
                    </p>
                  </div>
                </div>
              </article>
            ))
          )}
        </section>
      </div>
    </main>
  );
}
