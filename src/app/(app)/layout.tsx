import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";

/** Every page in this folder needs a login. API routes check it themselves. */
export default async function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  if (!(await getCurrentUser())) redirect("/login");
  return children;
}
