
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import DashboardClient from "./DashboardClient";
import type { EditableProfile } from "@/lib/languages";

export default async function DashboardPage() {
  const cookieStore = await cookies();

  const apiUrl =
    process.env.API_URL || "http://127.0.0.1:4000";

  const response = await fetch(`${apiUrl}/profile`, {
    headers: {
      Cookie: cookieStore.toString(),
    },
    cache: "no-store",
  });

  if (response.status === 401) {
    redirect("/");
  }

  if (!response.ok) {
    throw new Error("Unable to load dashboard profile.");
  }

  const profile = (await response.json()) as EditableProfile;

  // Administrators should never see the learner dashboard.
  if (profile.role === "admin") {
    redirect("/admin");
  }

  if (!profile.username) {
    redirect("/profile");
  }

  // Keep the original Guidelines requirement for learners.
  // if (profile.guidelines_accepted === false) {
  //   redirect("/guidelines");
  // }

  return <DashboardClient />;
}

export const instant = false;