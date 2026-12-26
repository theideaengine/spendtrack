import { redirect } from "next/navigation";
import { needsSetup } from "@/lib/setup";
import { LoginForm } from "./LoginForm";
import { loadLanguage } from "@/lib/language";

export const dynamic = "force-dynamic";

export default async function LoginPage() {
  await loadLanguage();
  if (await needsSetup()) redirect("/setup");
  return <LoginForm />;
}
