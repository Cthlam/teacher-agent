import { redirect } from "next/navigation";
import AuthForm from "@/components/AuthForm";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";

export default async function LoginPage() {
  if (await getCurrentUser()) redirect("/");
  const isSetup = (await prisma.user.count()) === 0;
  return <AuthForm isSetup={isSetup} />;
}
