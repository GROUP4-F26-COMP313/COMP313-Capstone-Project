import Link from "next/link";

const adminSections = [
  {
    title: "Certificate Management",
    description:
      "Review submitted language certificates and manage verification requests.",
    status: "In development",
  },
  {
    title: "User Management",
    description:
      "Manage user accounts and permissions.",
    status: "Coming soon",
  },
  {
    title: "Reports & Analytics",
    description:
      "View platform activity and administrative reports.",
    status: "Coming soon",
  },
  {
    title: "Settings",
    description:
      "Manage administrative preferences.",
    status: "Coming soon",
  },
];

export default function AdminPage() {
  return (
    <main className="min-h-screen bg-[#f8f8f2] px-6 py-8 text-[#304432]">
      <div className="mx-auto max-w-6xl">

        <header className="mb-12 flex items-center justify-between">
          <Link
            href="/dashboard"
            className="font-serif text-3xl"
          >
            holathere.
          </Link>

          <span className="rounded-full bg-[#e5ecd9] px-4 py-2 text-sm">
            Administration
          </span>
        </header>

        <section className="mb-10">
          <p className="mb-3 text-xs uppercase tracking-[0.2em] text-[#849575]">
            Administration Workspace
          </p>

          <h1 className="mb-4 font-serif text-5xl">
            Welcome, Admin.
          </h1>

          <p className="max-w-xl text-[#71816c]">
            Manage your community, review certificate
            submissions, and keep HolaThere running smoothly.
          </p>
        </section>

        <section className="grid gap-5 md:grid-cols-2">
          {adminSections.map((section) => (
            <article
              key={section.title}
              className="rounded-3xl border border-[#dde5d5] bg-white p-7"
            >
              <span className="mb-5 inline-block rounded-full bg-[#edf2e7] px-3 py-1 text-xs text-[#647c57]">
                {section.status}
              </span>

              <h2 className="mb-3 font-serif text-2xl">
                {section.title}
              </h2>

              <p className="mb-7 text-sm leading-6 text-[#798775]">
                {section.description}
              </p>

              {section.title === "Certificate Management" ? (
                <Link
                    href="/admin/certificates"
                    className="inline-block rounded-xl bg-[#55734d] px-5 py-3 text-sm font-medium text-white transition-colors hover:bg-[#405c39]"
                >
                    Manage certificates →
                </Link>
                ) : (
                <span className="text-sm font-medium text-[#849575]">
                    Not available yet
                </span>
                )}
            </article>
          ))}
        </section>

      </div>
    </main>
  );
}