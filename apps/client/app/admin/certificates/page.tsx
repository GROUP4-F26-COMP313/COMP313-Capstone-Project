import Link from "next/link";

const statuses = ["Pending", "Approved", "Rejected"];

export default function CertificatesPage() {
  return (
    <main className="min-h-screen bg-[#f8f8f2] px-5 py-10 text-[#304432]">
      <div className="mx-auto max-w-6xl">
        <Link
          href="/admin"
          className="text-sm text-[#627d55] hover:underline"
        >
          ← Back to Admin Dashboard
        </Link>

        <header className="my-10">
          <p className="mb-3 text-xs uppercase tracking-[0.2em] text-[#849575]">
            HolaThere Administration
          </p>
          <h1 className="font-serif text-4xl md:text-5xl">
            Certificate Management
          </h1>
          <p className="mt-4 text-sm text-[#71816c]">
            Review language certificates submitted by the community.
          </p>
        </header>

        <section className="mb-8 grid gap-4 sm:grid-cols-3">
          {statuses.map((status) => (
            <article
              key={status}
              className="rounded-2xl border border-[#dde5d5] bg-white p-6"
            >
              <p className="text-sm text-[#71816c]">{status}</p>
              <p className="mt-3 font-serif text-3xl">—</p>
            </article>
          ))}
        </section>

        <section className="rounded-3xl border border-[#dde5d5] bg-white p-6 md:p-8">
          <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-serif text-2xl">
              Certificate Submissions
            </h2>
            <span className="rounded-full bg-[#edf2e7] px-3 py-1 text-xs text-[#647c57]">
              Coming soon
            </span>
          </div>

          <div className="rounded-2xl border border-dashed border-[#d9e3d0] bg-[#fafbf6] px-5 py-16 text-center">
            <h3 className="font-serif text-2xl">
              Your review queue will appear here.
            </h3>
            <p className="mx-auto mt-3 max-w-md text-sm leading-6 text-[#71816c]">
              Once connected to the admin API, this page will
              display certificate submissions and provide
              approval and rejection actions.
            </p>
          </div>
        </section>
      </div>
    </main>
  );
}