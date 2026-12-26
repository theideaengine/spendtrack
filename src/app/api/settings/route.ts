import { NextRequest, NextResponse } from "next/server";
import { requireUserId } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { parseRequest, SettingsSchema } from "@/lib/validators";
import { translateStored } from "@/lib/translate-stored";
import { isLanguage, tr } from "@/lib/i18n";
import { LANGUAGE_COOKIE } from "@/lib/language";

export async function PATCH(request: NextRequest) {
  const userId = await requireUserId();
  if (!userId) return NextResponse.json({ error: tr("Unauthorized") }, { status: 401 });
  const parsed = await parseRequest(SettingsSchema, request);
  if (!parsed.success) return parsed.response;
  const { modules, mainCurrency, language } = parsed.data;
  await prisma.$transaction(async (tx) => {
    const before = language ? await tx.user.findUnique({ where: { id: userId }, select: { id: true, role: true, language: true } }) : null;
    if (language && before) await translateStored(tx, before, isLanguage(before.language) ? before.language : "en", language);
    await tx.user.update({
      where: { id: userId },
      data: { ...(modules && { modules: [...new Set(modules)] }), ...(mainCurrency && { mainCurrency }), ...(language && { language }) },
    });
  }, { timeout: 20_000 });
  const response = NextResponse.json({ ok: true });
  if (language) response.cookies.set(LANGUAGE_COOKIE, language, { path: "/", sameSite: "lax", maxAge: 365 * 24 * 3600 });
  return response;
}
