import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { Suspense, type ReactNode } from "react";

async function AdminGate({ children }: { children: ReactNode }) {
  const cookieStore = await cookies();
  const cookieHeader = cookieStore.toString();

  const apiUrl = process.env.API_URL || "http://127.0.0.1:4000";

  const response = await fetch(`${apiUrl}/admin/me`, {
    headers: {
      Cookie: cookieHeader,
    },
    cache: "no-store",
  });

  if (!response.ok) {
    redirect("/");
  }

  return <>{children}</>;
}

export default function AdminLayout({
  children,
}: {
  children: ReactNode;
}) {
  return (
    <Suspense
      fallback={
        <main className="min-h-screen bg-[#f8f8f2] p-10 text-[#304432]">
          Checking administrator access...
        </main>
      }
    >
      <AdminGate>{children}</AdminGate>
    </Suspense>
  );
}